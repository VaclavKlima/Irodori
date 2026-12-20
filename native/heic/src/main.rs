//! One bounded stdin/stdout request per process. HEVC samples are only decoded
//! or encoded by the host. The two platforms share container and gain-map math.
mod gain;
mod writer;

use heifer::{FileKind, HeifFile, ImageInfo, ItemId};
use std::ffi::c_void;
use std::io::{self, Read, Write};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAX_PIXELS: u64 = 512 * 1024 * 1024 / 16;
const FILE_LIMIT: usize = 128 * 1024 * 1024;

unsafe extern "C" {
    fn system_capabilities() -> i32;
    fn system_decode(
        input: *const u8,
        len: usize,
        item: u32,
        width: i32,
        height: i32,
        edge: i32,
        display: bool,
        rgba: *mut u8,
    ) -> bool;
    fn system_encode(
        rgb: *const u8,
        width: i32,
        height: i32,
        quality: i32,
        output: *mut c_void,
    ) -> bool;
}

// Called only by system_encode while the output vector is exclusively borrowed.
#[unsafe(no_mangle)]
unsafe extern "C" fn append_encoded(output: *mut c_void, data: *const u8, len: usize) -> bool {
    let bytes = unsafe { &mut *output.cast::<Vec<u8>>() };
    if data.is_null() || len > FILE_LIMIT - bytes.len() {
        return false;
    }
    bytes.extend_from_slice(unsafe { std::slice::from_raw_parts(data, len) });
    true
}

fn encode_plane(rgb: &[u8], width: u32, height: u32, quality: u8) -> Result<Vec<u8>> {
    check_size(width, height, MAX_PIXELS)?;
    if rgb.len() != width as usize * height as usize * 3 {
        return Err("Invalid RGB plane".into());
    }
    let mut output = Vec::new();
    // Both adapters copy the compressed bytes before returning.
    if !unsafe {
        system_encode(
            rgb.as_ptr(),
            width as i32,
            height as i32,
            quality.into(),
            std::ptr::from_mut(&mut output).cast(),
        )
    } {
        return Err("The system HEVC encoder could not encode this photo.".into());
    }
    let file = HeifFile::parse(&output)?;
    let info = image_info(&file, file.primary_id)?;
    if (info.width, info.height) != (width, height) {
        return Err("The system encoder changed the image dimensions.".into());
    }
    Ok(output)
}

fn check_size(width: u32, height: u32, limit: u64) -> Result<()> {
    if !(1..=32768).contains(&width)
        || !(1..=32768).contains(&height)
        || u64::from(width) * u64::from(height) > limit
    {
        return Err("HEIC dimensions exceed the supported image limit.".into());
    }
    Ok(())
}

fn image_info(file: &HeifFile, id: ItemId) -> Result<ImageInfo> {
    let info = heifer::item_info(file, id)?;
    let hevc = |tile| {
        file.hevc_config(tile).is_ok_and(|config| config.is_some())
            && file
                .item(tile)
                .is_ok_and(|item| &item.item_type.0 == b"hvc1")
    };
    let valid = match &info.item_type.0 {
        b"hvc1" => hevc(id),
        b"grid" => file.referenced_items(id, b"dimg").iter().copied().all(hevc),
        _ => false,
    };
    if !valid || !matches!(info.kind, FileKind::Heic | FileKind::Heif) {
        return Err("Expected an HEVC still image.".into());
    }
    check_size(info.width, info.height, MAX_PIXELS * 4)?;
    Ok(info)
}

fn decode(
    bytes: &[u8],
    item: ItemId,
    info: &ImageInfo,
    edge: u32,
    display: bool,
) -> Result<Vec<u8>> {
    let (mut width, mut height) = (info.width, info.height);
    if edge != 0 && width.max(height) > edge {
        let scale = f64::from(edge) / f64::from(width.max(height));
        width = (f64::from(width) * scale).round().max(1.0) as u32;
        height = (f64::from(height) * scale).round().max(1.0) as u32;
    }
    check_size(width, height, MAX_PIXELS)?;
    let mut rgba = vec![0; width as usize * height as usize * 4];
    if !unsafe {
        system_decode(
            bytes.as_ptr(),
            bytes.len(),
            item,
            width as i32,
            height as i32,
            edge as i32,
            display,
            rgba.as_mut_ptr(),
        )
    } {
        return Err("The system HEVC decoder could not read this image or gain map.".into());
    }
    Ok(rgba)
}

fn input(limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    io::stdin()
        .lock()
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.is_empty() || bytes.len() > limit {
        return Err("Invalid HEIC input size.".into());
    }
    Ok(bytes)
}

fn run() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let command = args.next().ok_or("Missing operation")?;
    let flags = unsafe { system_capabilities() };
    if flags & 1 == 0 {
        return Err("HEIC needs a system HEVC decoder.".into());
    }
    if command == "probe" || command == "encode" {
        if flags & 2 == 0 {
            return Err("HEIC export needs a system HEVC encoder.".into());
        }
        if command == "probe" {
            println!("heic-system-v1");
            return Ok(());
        }
        let mut next = || args.next().ok_or("Incomplete HEIC parameters");
        let width = next()?.parse()?;
        let height = next()?.parse()?;
        let quality = next()?.parse()?;
        let headroom: f32 = next()?.parse()?;
        check_size(width, height, MAX_PIXELS)?;
        let limit = width as usize * height as usize * if headroom > 1.0 { 11 } else { 3 };
        let encoded = writer::encode(&input(limit + 65536)?, width, height, quality, headroom)?;
        if encoded.len() > FILE_LIMIT {
            return Err("HEIC output exceeds 128 MiB.".into());
        }
        io::stdout().lock().write_all(&encoded)?;
        return Ok(());
    }
    let bytes = input(FILE_LIMIT)?;
    let file = HeifFile::parse(&bytes)?;
    let info = image_info(&file, file.primary_id)?;
    match command.as_str() {
        "inspect" => {
            let (mut kind, mut headroom, mut warning) = (0, 0.0, String::new());
            if args.next().as_deref() == Some("gain") {
                match gain::read(&bytes, &file, &info) {
                    Ok(Some(map)) => {
                        kind = map.kind as u8;
                        headroom = map.headroom;
                    }
                    Ok(None) => {}
                    Err(e) => {
                        kind = 3;
                        warning = e.to_string();
                    }
                }
            }
            println!(
                "{} {} {} {kind} {headroom} {warning}",
                info.width, info.height, info.bit_depth
            );
        }
        "primary" => {
            let edge: u32 = args.next().ok_or("Missing preview size")?.parse()?;
            if edge > 32768 {
                return Err("Invalid preview size".into());
            }
            let primary = decode(&bytes, 0, &info, edge, true)?;
            #[cfg(target_os = "linux")]
            let primary = gain::to_srgb(&file, primary)?;
            io::stdout().lock().write_all(&primary)?;
        }
        "hdr" => {
            let map = gain::read(&bytes, &file, &info)?.ok_or("Missing HEIC gain map.")?;
            let base = decode(&bytes, 0, &info, 0, false)?;
            map.reconstruct(&base, info.width, info.height, io::stdout().lock())?;
        }
        _ => return Err("Unknown HEIC request.".into()),
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("HEIC: {error}");
        std::process::exit(1);
    }
}
