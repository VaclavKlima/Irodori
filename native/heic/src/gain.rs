use crate::{MAX_PIXELS, Result, decode, image_info};
use heifer::{APPLE_GAIN_MAP, Exif, HeifFile, ImageInfo, item_auxiliary_images};
use heifer_isobmff::boxes::{ColorInfo, Property};
use std::io::Write;

pub enum Kind {
    Iso = 1,
    Apple = 2,
}

pub struct Map {
    pub kind: Kind,
    pub headroom: f32,
    space: u16,
    width: u32,
    height: u32,
    samples: Vec<u8>,
    // ISO min/max log gain, gamma, base and alternate offsets per channel.
    channels: Vec<[f32; 5]>,
}

// Gains operate in the primary's linear RGB, not linear sRGB.
// Only admit matrix profiles with the sRGB transfer and known D50-adapted colorants.
fn icc_primaries(icc: &[u8]) -> Option<u16> {
    let word = |p| Some(u32::from_be_bytes(icc.get(p..p + 4)?.try_into().ok()?) as usize);
    let tags = icc.get(132..132 + word(128)?.min(256) * 12)?;
    let tag = |name| {
        let i = tags
            .as_chunks::<12>()
            .0
            .iter()
            .position(|entry| &entry[..4] == name)?;
        let offset = word(136 + i * 12)?;
        icc.get(offset..offset.checked_add(word(140 + i * 12)?)?)
    };
    let fixed = |v: &[u8; 4]| i32::from_be_bytes(*v) as f32 / 65536.0;
    for name in [b"rTRC", b"gTRC", b"bTRC"] {
        let trc = tag(name)?;
        if trc.get(..10)? != b"para\0\0\0\0\0\x03"
            || trc
                .get(12..32)?
                .as_chunks::<4>()
                .0
                .iter()
                .zip([2.4, 1.0 / 1.055, 0.055 / 1.055, 1.0 / 12.92, 0.04045])
                .any(|(v, expected)| (fixed(v) - expected).abs() > 0.001)
        {
            return None;
        }
    }
    let mut xyz = Vec::new();
    for name in [b"rXYZ", b"gXYZ", b"bXYZ"] {
        let entry = tag(name)?;
        if entry.get(..4)? != b"XYZ " {
            return None;
        }
        xyz.extend(entry.get(8..20)?.as_chunks::<4>().0.iter().map(fixed));
    }
    let matches = |matrix: [f32; 9]| xyz.iter().zip(matrix).all(|(a, b)| (a - b).abs() < 0.003);
    if matches([
        0.436, 0.222, 0.014, 0.385, 0.717, 0.097, 0.143, 0.061, 0.714,
    ]) {
        Some(1)
    } else if matches([0.515, 0.241, 0.0, 0.292, 0.692, 0.042, 0.157, 0.067, 0.784]) {
        Some(12)
    } else {
        None
    }
}

fn primaries(file: &HeifFile, hdr: bool) -> Result<u16> {
    let mut space = None;
    for property in file.item_properties(file.primary_id)? {
        let Property::Color(color) = property else {
            continue;
        };
        let value = match color {
            ColorInfo::Nclx {
                primaries: p @ (1 | 12),
                transfer: 13,
                ..
            } => *p,
            ColorInfo::Nclx {
                primaries: 1 | 2,
                transfer: 2,
                ..
            } if !hdr => 1,
            ColorInfo::Icc(icc) => icc_primaries(icc).ok_or("Unsupported HEIC ICC profile")?,
            _ => return Err("Expected an sRGB or Display P3 primary with sRGB transfer".into()),
        };
        if space.replace(value).is_some_and(|s| s != value) {
            return Err("Conflicting gain-map color profiles".into());
        }
    }
    if hdr && space.is_none() {
        return Err("Missing gain-map primary color profile".into());
    }
    Ok(space.unwrap_or(1))
}

pub fn read(bytes: &[u8], file: &HeifFile, base: &ImageInfo) -> Result<Option<Map>> {
    let aux = item_auxiliary_images(file, file.primary_id)?;
    let mut apple = aux.iter().filter(|aux| aux.urn == APPLE_GAIN_MAP);
    let mut maps = file
        .items
        .iter()
        .filter(|item| &item.item_type.0 == b"tmap");
    let mut channels = Vec::new();
    let (kind, id, headroom) = if let Some(item) = maps.next() {
        let [primary, map] = file.referenced_items(item.id, b"dimg") else {
            return Err("Invalid ISO gain-map references".into());
        };
        if *primary != file.primary_id || maps.next().is_some() || *map == *primary {
            return Err("Ambiguous ISO gain-map primary".into());
        }
        // Restrict the decoder to SDR bases, base-space gains and supported headroom.
        if file.stored_size(item.id)? > 4096 {
            return Err("Oversized ISO metadata".into());
        }
        let payload = file.item_data(item.id)?;
        if payload.len() < 22
            || payload[..3] != [0, 0, 0]
            || !matches!(payload[5], 0x40 | 0xc0)
            || payload.len() != if payload[5] == 0x40 { 62 } else { 142 }
            || payload[6..10] != [0; 4]
            || payload[10..14] == [0; 4]
        {
            return Err("Unsupported ISO gain-map version, base or color space".into());
        }
        // A malformed ISO descriptor must not fall through to a different Apple
        // auxiliary on a dual-map file and be announced as ISO.
        for channel in payload[22..].as_chunks::<40>().0 {
            let mut values = [0.0; 5];
            for (i, ratio) in channel.as_chunks::<8>().0.iter().enumerate() {
                let numerator = if i == 2 {
                    u32::from_be_bytes(ratio[..4].try_into()?) as f64
                } else {
                    i32::from_be_bytes(ratio[..4].try_into()?) as f64
                };
                values[i] = numerator / u32::from_be_bytes(ratio[4..].try_into()?) as f64;
            }
            let [low, high, gamma, base_offset, alternate_offset] = values;
            if !values.iter().all(|v| v.is_finite())
                || low > high
                || low < -32.0
                || high > 32.0
                || gamma <= 0.0
                || base_offset.abs() > 1.0
                || alternate_offset.abs() > 1.0
            {
                return Err("Invalid ISO gain-map channel metadata".into());
            }
            channels.push(values.map(|v| v as f32));
        }
        let stops = u32::from_be_bytes(payload[14..18].try_into()?) as f64
            / u32::from_be_bytes(payload[18..22].try_into()?) as f64;
        (Kind::Iso, *map, stops.exp2() as f32)
    } else if let Some(image) = apple.next() {
        if apple.next().is_some() {
            return Err("Ambiguous Apple gain maps".into());
        }
        if !file
            .xmp(image.id)?
            .is_some_and(|xmp| xmp.windows(17).any(|s| s == b"HDRGainMapVersion"))
        {
            return Err("Missing Apple gain-map version".into());
        }
        let exif = file.exif(file.primary_id)?;
        let headroom = exif
            .as_deref()
            .and_then(Exif::parse)
            .and_then(|exif| exif.apple_hdr_headroom())
            .ok_or("Missing Apple gain-map headroom")?;
        (Kind::Apple, image.id, headroom)
    } else {
        return Ok(None);
    };
    let space = primaries(file, true)?;
    let map = image_info(file, id)?;
    if u64::from(base.width) * u64::from(base.height) > MAX_PIXELS
        || id == 0
        || map.width > base.width
        || map.height > base.height
        || map.has_alpha
    {
        return Err("Unsupported gain-map dimensions or alpha".into());
    }
    if !(headroom > 1.0 && headroom <= 10.0001) {
        return Err("Unsupported gain-map headroom (expected over 1× and at most 10×)".into());
    }
    if base.has_alpha
        && decode(bytes, 0, base, 0, false)?
            .as_chunks::<4>()
            .0
            .iter()
            .any(|p| p[3] != 255)
    {
        return Err("Transparent gain-map images are unsupported".into());
    }
    let samples = decode(bytes, id, &map, 0, false)?;
    if samples.as_chunks::<4>().0.iter().any(|p| p[3] != 255) {
        return Err("Incomplete or transparent gain map".into());
    }
    Ok(Some(Map {
        kind,
        headroom,
        space,
        width: map.width,
        height: map.height,
        samples,
        channels,
    }))
}

pub fn linear_table() -> [f32; 256] {
    std::array::from_fn(|i| {
        let v = i as f32 / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    })
}

// Unlike ImageIO, libheif performs YCbCr conversion but not gamut conversion.
#[cfg(target_os = "linux")]
pub fn to_srgb(file: &HeifFile, mut pixels: Vec<u8>) -> Result<Vec<u8>> {
    if primaries(file, false)? == 12 {
        let lut = linear_table();
        let srgb = |v: f32| {
            let encoded = if v <= 0.0031308 {
                12.92 * v
            } else {
                1.055 * v.powf(1.0 / 2.4) - 0.055
            };
            (255.0 * encoded).round() as u8
        };
        for p in pixels.as_chunks_mut::<4>().0 {
            let (r, g, b) = (lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]);
            p[0] = srgb(1.22494 * r - 0.22494 * g);
            p[1] = srgb(-0.042057 * r + 1.042057 * g);
            p[2] = srgb(-0.019638 * r - 0.078636 * g + 1.098274 * b);
        }
    }
    Ok(pixels)
}

// Bilinear interpolation at pixel centers, including reduced-size maps.
fn axis(i: u32, length: u32, samples: u32) -> (usize, usize, f32) {
    let p =
        ((i as f32 + 0.5) * samples as f32 / length as f32 - 0.5).clamp(0.0, (samples - 1) as f32);
    (
        p as usize,
        (p as usize + 1).min(samples as usize - 1),
        p.fract(),
    )
}

impl Map {
    fn apply(&self, channel: usize, sdr: f32, sample: f32) -> f32 {
        match self.kind {
            Kind::Apple => sdr * (1.0 + (self.headroom - 1.0) * sample.powf(2.2)),
            Kind::Iso => {
                let [min, max, gamma, base_offset, alt_offset] = self.channels[channel];
                let log_gain = min + (max - min) * sample.powf(1.0 / gamma);
                (sdr + base_offset) * log_gain.exp2() - alt_offset
            }
        }
    }

    pub fn reconstruct(
        &self,
        base: &[u8],
        width: u32,
        height: u32,
        mut output: impl Write,
    ) -> Result<()> {
        let matrix = if self.space == 12 {
            [
                [0.753833, 0.198597, 0.047570],
                [0.045744, 0.941777, 0.012479],
                [-0.001210, 0.017602, 0.983608],
            ]
        } else {
            [
                [0.6274039, 0.32928303, 0.043313064],
                [0.06909729, 0.9195404, 0.011362316],
                [0.01639144, 0.08801331, 0.89559525],
            ]
        };
        let lut = linear_table();
        let mut row_bytes = Vec::with_capacity(width as usize * 16);
        for (y, line) in base.chunks_exact(width as usize * 4).enumerate() {
            let (y0, y1, fy) = axis(y as u32, height, self.height);
            row_bytes.clear();
            for (x, p) in line.as_chunks::<4>().0.iter().enumerate() {
                let (x0, x1, fx) = axis(x as u32, width, self.width);
                let mut pixel = [0.0; 3];
                for c in 0..3 {
                    let channel = if self.channels.len() == 3 { c } else { 0 };
                    let at = |x: usize, y: usize| {
                        self.samples[(y * self.width as usize + x) * 4 + channel] as f32
                    };
                    let mix = |y| at(x0, y) * (1.0 - fx) + at(x1, y) * fx;
                    let sample = (mix(y0) * (1.0 - fy) + mix(y1) * fy) / 255.0;
                    pixel[c] = self.apply(channel, lut[p[c] as usize], sample);
                }
                for row in matrix {
                    let v = row[0] * pixel[0] + row[1] * pixel[1] + row[2] * pixel[2];
                    if !v.is_finite() || v.abs() > 100.0 {
                        return Err("Invalid HDR HEIC sample".into());
                    }
                    row_bytes.extend_from_slice(&v.to_le_bytes());
                }
                row_bytes.extend_from_slice(&1f32.to_le_bytes());
            }
            output.write_all(&row_bytes)?;
        }
        Ok(())
    }
}
