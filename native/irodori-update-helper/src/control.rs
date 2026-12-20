//! The caller pins a private working directory before entering the transaction.
use anyhow::{Context, Result, ensure};
use rustix::fs::{self, Mode, OFlags};
use std::fs::File;
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;

pub const MAX_CONTROL: usize = 64 * 1024;
pub const GUARD: &str = "data.guard";
const FLAGS: OFlags = OFlags::NOFOLLOW
    .union(OFlags::NONBLOCK)
    .union(OFlags::CLOEXEC);

fn checked(file: File, mode: u32, directory: bool) -> Result<File> {
    let m = file.metadata()?;
    ensure!(
        (if directory {
            m.is_dir()
        } else {
            m.is_file() && m.nlink() == 1
        }) && m.uid() == rustix::process::geteuid().as_raw()
            && m.mode() & 0o7777 == mode
            && m.dev() == std::fs::metadata(".")?.dev(),
        "not a private same-volume file"
    );
    Ok(file)
}

pub fn directory(name: &str) -> Result<File> {
    let fd = fs::open(name, FLAGS | OFlags::DIRECTORY, Mode::empty())?;
    checked(fd.into(), 0o700, true)
}

pub fn lock(name: &str) -> Result<File> {
    let root = directory(".")?;
    let fd = fs::openat(&root, name, FLAGS | OFlags::RDWR, Mode::empty())?;
    let file = checked(fd.into(), 0o600, false)?;
    file.try_lock().context("installation busy")?;
    Ok(file)
}

pub fn read_at(root: &File, name: &str, mode: u32) -> Result<Vec<u8>> {
    let fd = fs::openat(root, name, FLAGS | OFlags::RDONLY, Mode::empty())?;
    let file = checked(fd.into(), mode, false)?;
    let mut bytes = vec![];
    file.take(MAX_CONTROL as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= MAX_CONTROL, "oversize file");
    Ok(bytes)
}

pub fn read(name: &str) -> Result<Vec<u8>> {
    read_at(&directory(".")?, name, 0o600)
}

pub fn create(root: &File, name: &str, mode: u32, bytes: &[u8]) -> Result<()> {
    let fd = fs::openat(
        root,
        name,
        FLAGS | OFlags::CREATE | OFlags::EXCL | OFlags::WRONLY,
        Mode::from_raw_mode(mode as _),
    )?;
    let mut file = checked(fd.into(), mode, false)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

pub fn exists(name: &str) -> Result<bool> {
    match std::fs::symlink_metadata(name) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

pub fn write_guard(bytes: &[u8]) -> Result<()> {
    let root = directory(".")?;
    create(&root, GUARD, 0o600, bytes)?;
    root.sync_all()?;
    Ok(())
}

pub fn remove_control(name: &str) -> Result<()> {
    std::fs::remove_file(name)?;
    directory(".")?.sync_all()?;
    Ok(())
}

pub fn replace(name: &str, bytes: &[u8]) -> Result<()> {
    let root = directory(".")?;
    let tmp = format!("{name}.next");
    create(&root, &tmp, 0o600, bytes)?;
    std::fs::rename(tmp, name)?;
    root.sync_all()?;
    Ok(())
}
