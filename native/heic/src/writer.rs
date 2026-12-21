use crate::{MAX_PIXELS, Result, decode, encode_plane, gain::linear_table, image_info};
use heifer::{HeifFile, ItemId};
use heifer_isobmff::boxes::ColorInfo;
use heifer_isobmff::writer::{HeifWriter, ImageSpec};

const SRGB: ColorInfo = ColorInfo::Nclx {
    primaries: 1,
    transfer: 13,
    matrix: 6,
    full_range: true,
};
const GAIN: ColorInfo = ColorInfo::Nclx {
    primaries: 2,
    transfer: 2,
    matrix: 6,
    full_range: true,
};
const OFFSET: f32 = 1.0 / 64.0;

// Copy just the system encoder's pictures and geometry, not incidental metadata.
fn add_picture(
    writer: &mut HeifWriter,
    file: &HeifFile,
    id: ItemId,
    color: Option<ColorInfo>,
    hidden: bool,
) -> Result<ItemId> {
    let config = file.hevc_config(id)?.ok_or("Missing HEVC configuration")?;
    // ImageIO writes 4:4:4 at quality 100, 4:2:0 at lower qualities.
    // Preserve the actual hvcC, including each plane's chroma format.
    if config.nal_length_size != 4
        || !matches!(config.chroma_format, 1 | 3)
        || config.bit_depth_luma != 8
        || config.bit_depth_chroma != 8
    {
        return Err(
            "Expected 8-bit 4:2:0 or 4:4:4 HEVC with four-byte lengths from the system encoder."
                .into(),
        );
    }
    let (width, height) = file.image_size(id)?.ok_or("Missing coded dimensions")?;
    let data = file.item_data(id)?;
    let mut remaining = data.as_ref();
    let mut slices = Vec::new();
    while !remaining.is_empty() {
        let (prefix, rest) = remaining
            .split_at_checked(4)
            .ok_or("Truncated HEVC length")?;
        let size = u32::from_be_bytes(prefix.try_into()?) as usize;
        let (nal, tail) = rest
            .split_at_checked(size)
            .ok_or("Truncated HEVC picture")?;
        slices.push(nal.to_vec());
        remaining = tail;
    }
    let mut spec = ImageSpec::new(width, height, config.clone(), &slices);
    spec.color = color;
    spec.hidden = hidden;
    let info = heifer::item_info(file, id)?;
    if (width, height) != (info.width, info.height) {
        spec.crop = Some((info.width, info.height));
    }
    Ok(writer.add_image(&spec))
}

fn add_plane(writer: &mut HeifWriter, bytes: &[u8], gain: bool) -> Result<ItemId> {
    let file = HeifFile::parse(bytes)?;
    let id = file.primary_id;
    let color = if gain { GAIN } else { SRGB };
    if &file.primary_item()?.item_type.0 != b"grid" {
        return add_picture(writer, &file, id, Some(color), gain);
    }
    let grid = file.grid(id)?;
    let mut tiles = Vec::new();
    for &tile in file.referenced_items(id, b"dimg") {
        tiles.push(add_picture(writer, &file, tile, None, true)?);
    }
    let (w, h) = (grid.output_width, grid.output_height);
    Ok(if gain {
        writer.add_hidden_grid(grid.rows, grid.columns, w, h, &tiles, Some(&color))
    } else {
        writer.add_grid(grid.rows, grid.columns, w, h, &tiles, Some(&color), None)
    })
}

fn half(bytes: &[u8]) -> f32 {
    let bits = u16::from_le_bytes([bytes[0], bytes[1]]) as u32;
    let exponent = bits >> 10;
    if exponent == 0 {
        return (bits as f32) / 16777216.0;
    }
    if exponent >= 31 {
        return f32::NAN;
    }
    f32::from_bits((bits + (112 << 10)) << 13)
}

// ISO 21496-1 version 0, three channels, use_base_colour_space. The common
// log range keeps neutral gains neutral through YCbCr coding.
fn gain_plane(primary: &[u8], hdr: &[u8], headroom: f32) -> Result<(Vec<u8>, Vec<u8>)> {
    let file = HeifFile::parse(primary)?;
    let base = decode(primary, 0, &image_info(&file, file.primary_id)?, 0, false)?;
    let lut = linear_table();
    let mut gains = Vec::with_capacity(hdr.len() / 8 * 3);
    let (mut low, mut high) = (0.0_f32, headroom.log2());
    for (sdr, pixel) in base.as_chunks::<4>().0.iter().zip(hdr.as_chunks::<8>().0) {
        let (r, g, b) = (half(pixel), half(&pixel[2..]), half(&pixel[4..]));
        // The export renderer supplies linear Rec.2020; gains are in linear sRGB.
        let rgb = [
            1.660491 * r - 0.5876411 * g - 0.07284986 * b,
            -0.12455048 * r + 1.1328999 * g - 0.008349423 * b,
            -0.018150764 * r - 0.1005789 * g + 1.1187297 * b,
        ];
        for (c, v) in rgb.into_iter().enumerate() {
            if !v.is_finite() {
                return Err("Invalid HDR HEIC input sample".into());
            }
            let gain = ((v.clamp(0.0, 10.0) + OFFSET) / (lut[sdr[c] as usize] + OFFSET)).log2();
            low = low.min(gain);
            high = high.max(gain);
            gains.push(gain);
        }
    }
    let pixels = gains
        .into_iter()
        .map(|g| ((g - low) * 255.0 / (high - low)).round() as u8)
        .collect();
    let mut payload = vec![0, 0, 0, 0, 0, 0xc0];
    let mut ratio = |v: f32| {
        payload.extend_from_slice(&((v * 1_000_000.0).round() as i32).to_be_bytes());
        payload.extend_from_slice(&1_000_000u32.to_be_bytes());
    };
    ratio(0.0);
    ratio(headroom.log2());
    for _ in 0..3 {
        for v in [low, high, 1.0, OFFSET, OFFSET] {
            ratio(v);
        }
    }
    Ok((pixels, payload))
}

/// Input layout: packed RGB8, optional RGBA16F (little endian), optional allowlisted TIFF EXIF.
pub fn encode(
    input: &[u8],
    width: u32,
    height: u32,
    quality: u8,
    headroom: f32,
) -> Result<Vec<u8>> {
    let pixels = u64::from(width) * u64::from(height);
    if pixels == 0
        || pixels > MAX_PIXELS
        || !(1..=100).contains(&quality)
        || !(headroom == 0.0 || headroom > 1.0 && headroom <= 10.0)
    {
        return Err("Invalid HEIC export parameters".into());
    }
    let (rgb, rest) = input
        .split_at_checked(pixels as usize * 3)
        .ok_or("Incomplete HEIC primary")?;
    let (hdr, exif) = rest
        .split_at_checked(if headroom > 1.0 {
            pixels as usize * 8
        } else {
            0
        })
        .ok_or("Incomplete HEIC HDR")?;
    let primary = encode_plane(rgb, width, height, quality)?;
    let mut writer = HeifWriter::new();
    let base = add_plane(&mut writer, &primary, false)?;
    if !exif.is_empty() {
        writer.add_exif(base, exif);
    }
    if !hdr.is_empty() {
        let (map, payload) = gain_plane(&primary, hdr, headroom)?;
        let encoded = encode_plane(&map, width, height, quality.max(90))?;
        let gain = add_plane(&mut writer, &encoded, true)?;
        let alternate = ColorInfo::Nclx {
            primaries: 1,
            transfer: 16,
            matrix: 6,
            full_range: true,
        };
        writer.add_tmap(base, gain, width, height, Some(&alternate), &payload);
    }
    writer.set_primary(base);
    Ok(writer.finish())
}
