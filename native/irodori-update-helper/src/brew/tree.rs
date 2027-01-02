//! A snapshot covers every entry, including directories, links, bytes, modes
//! and quarantine. Identity is separate: a clone must have the same content
//! but different inodes. Never follow a link when retiring an inactive tree.
use super::mac;
use crate::control;
use anyhow::{Context, Result, ensure};
use rustix::fs::{self, AtFlags, Mode, OFlags, RenameFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{File, symlink_metadata};
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

const LIMIT: u64 = 32 * 1024 * 1024;
const FLAGS: OFlags = OFlags::NOFOLLOW
    .union(OFlags::CLOEXEC)
    .union(OFlags::NONBLOCK);
type Inventory = BTreeMap<String, (u64, String)>;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub inode: u64,
    pub digest: String,
}

pub fn directory(path: &Path) -> Result<File> {
    ensure!(path.canonicalize()? == path, "noncanonical directory");
    let file = File::from(fs::open(path, FLAGS | OFlags::DIRECTORY, Mode::empty())?);
    let m = file.metadata()?;
    ensure!(
        m.uid() == rustix::process::geteuid().as_raw()
            && m.dev() == symlink_metadata(".")?.dev()
            && m.mode() & 0o022 == 0,
        "untrusted directory"
    );
    Ok(file)
}

fn visit(root: &Path, path: &Path, out: &mut Inventory, budget: &mut u64) -> Result<()> {
    let relative = path
        .strip_prefix(root)?
        .to_str()
        .context("non-UTF8 entry")?;
    ensure!(
        out.len() < 60_000 && relative.len() < 2048 && relative.split('/').count() <= 64,
        "inventory limit"
    );
    let m = symlink_metadata(path)?;
    ensure!(
        m.uid() == rustix::process::geteuid().as_raw()
            && m.dev() == symlink_metadata(".")?.dev()
            && (m.is_symlink() || m.mode() & 0o6022 == 0),
        "untrusted entry"
    );
    let mut hash = Sha256::new();
    hash.update(m.mode().to_le_bytes());
    let mut mark = [0; 4096];
    match fs::lgetxattr(path, "com.apple.quarantine", &mut mark[..]) {
        Ok(n) => {
            hash.update((n as u64).to_le_bytes());
            hash.update(&mark[..n]);
        }
        Err(rustix::io::Errno::NOATTR) => hash.update(0u64.to_le_bytes()),
        Err(e) => return Err(e.into()),
    }
    if m.is_symlink() {
        hash.update(std::fs::read_link(path)?.as_os_str().as_encoded_bytes());
    } else if m.is_file() {
        ensure!(
            m.nlink() == 1 && m.size() <= *budget,
            "linked or oversized file"
        );
        *budget -= m.size();
        let file = File::from(fs::open(path, FLAGS, Mode::empty())?);
        ensure!(file.metadata()?.ino() == m.ino(), "file changed");
        let mut reader = file.take(m.size() + 1);
        let mut buf = vec![0; 128 * 1024];
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hash.update(&buf[..n]);
        }
        ensure!(reader.limit() == 1, "length changed");
    } else {
        ensure!(m.is_dir(), "unexpected file type");
    }
    out.insert(relative.to_owned(), (m.ino(), hex::encode(hash.finalize())));
    if m.is_dir() {
        for entry in std::fs::read_dir(path)? {
            visit(root, &entry?.path(), out, budget)?;
        }
    }
    let after = symlink_metadata(path)?;
    ensure!(
        m.ino() == after.ino()
            && m.ctime() == after.ctime()
            && m.ctime_nsec() == after.ctime_nsec(),
        "entry changed"
    );
    Ok(())
}

fn inventory(path: &Path) -> Result<Inventory> {
    directory(path)?;
    let mut output = Inventory::new();
    let mut budget = 6 * 1024u64.pow(3);
    visit(path, path, &mut output, &mut budget)?;
    Ok(output)
}

fn snapshot(files: &Inventory) -> Result<Snapshot> {
    let bytes = serde_json::to_vec(files)?;
    ensure!(bytes.len() as u64 <= LIMIT, "oversize inventory");
    Ok(Snapshot {
        inode: files[""].0,
        digest: hex::encode(Sha256::digest(bytes)),
    })
}

pub fn measure(path: &Path) -> Result<Snapshot> {
    snapshot(&inventory(path)?)
}

pub fn backup(source: &Path, dest: &Path) -> Result<(Snapshot, Snapshot)> {
    let before = inventory(source)?;
    mac::clone(source, dest)?;
    let cloned = inventory(dest)?;
    ensure!(
        before.len() == cloned.len()
            && before.iter().all(|(name, (id, digest))| {
                cloned
                    .get(name)
                    .is_some_and(|(other, bytes)| other != id && bytes == digest)
            }),
        "incomplete APFS backup"
    );
    directory(dest)?.sync_all()?;
    control::directory(".")?.sync_all()?;
    Ok((snapshot(&before)?, snapshot(&cloned)?))
}

pub fn needs_exchange(
    active: &Path,
    retained: &Path,
    original: &Snapshot,
    replacement: &Snapshot,
) -> Result<bool> {
    let a = measure(active)?;
    let b = measure(retained)?;
    if &a == original && &b == replacement {
        return Ok(false);
    }
    ensure!(
        &a == replacement && &b == original,
        "ambiguous recovery pair"
    );
    Ok(true)
}

pub fn exchange(
    active: &Path,
    retained: &Path,
    original: &Snapshot,
    replacement: &Snapshot,
) -> Result<()> {
    if !needs_exchange(active, retained, original, replacement)? {
        return Ok(());
    }
    let container = active.parent().context("no parent")?;
    let parent = directory(container)?;
    let storage = control::directory(".")?;
    fs::renameat_with(
        &parent,
        active.file_name().unwrap(),
        &storage,
        retained.file_name().unwrap(),
        RenameFlags::EXCHANGE,
    )?;
    parent.sync_all()?;
    storage.sync_all()?;
    ensure!(
        measure(active)? == *original && measure(retained)? == *replacement,
        "restore changed"
    );
    Ok(())
}

// Keep a verified manifest while removing a tree, so partial cleanup can
// resume without recursively deleting new or substituted files.
pub fn retire(path: &Path, expected: &Snapshot, manifest: &str) -> Result<()> {
    if !path.try_exists()? {
        ensure!(symlink_metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound));
        if control::exists(manifest)? {
            read_manifest(manifest, expected)?;
            control::remove_control(manifest)?;
        }
        return Ok(());
    }
    let files = inventory(path)?;
    ensure!(files[""].0 == expected.inode, "substituted backup");
    if control::exists(manifest)? {
        let known = read_manifest(manifest, expected)?;
        ensure!(
            files
                .iter()
                .all(|(name, entry)| known.get(name) == Some(entry)),
            "unknown residue"
        );
    } else {
        ensure!(snapshot(&files)? == *expected, "changed backup");
        let mut file = File::from(fs::open(
            manifest,
            FLAGS | OFlags::CREATE | OFlags::EXCL | OFlags::WRONLY,
            Mode::RUSR | Mode::WUSR,
        )?);
        file.write_all(&serde_json::to_vec(&files)?)?;
        file.sync_all()?;
        control::directory(".")?.sync_all()?;
    }
    let exe = path.join("Contents/MacOS/Irodori");
    if files.contains_key("Contents/MacOS/Irodori") {
        mac::unused(&exe)?;
    }
    for (name, (ino, _)) in files.iter().rev() {
        let child = if name.is_empty() {
            path.to_owned()
        } else {
            path.join(name)
        };
        let parent = child.parent().context("no parent")?;
        let dir = directory(parent)?;
        let entry = child.file_name().context("no entry")?;
        let info = fs::statat(&dir, entry, AtFlags::SYMLINK_NOFOLLOW)?;
        ensure!(info.st_ino == *ino, "substituted entry");
        let flags = if fs::FileType::from_raw_mode(info.st_mode) == fs::FileType::Directory {
            AtFlags::REMOVEDIR
        } else {
            AtFlags::empty()
        };
        fs::unlinkat(&dir, entry, flags)?;
    }
    control::remove_control(manifest)
}

fn read_manifest(name: &str, expected: &Snapshot) -> Result<Inventory> {
    let file = File::from(fs::open(name, FLAGS, Mode::empty())?);
    let m = file.metadata()?;
    ensure!(
        m.is_file()
            && m.nlink() == 1
            && m.size() <= LIMIT
            && m.mode() & 0o777 == 0o600
            && m.uid() == rustix::process::geteuid().as_raw(),
        "untrusted cleanup manifest"
    );
    let mut bytes = vec![];
    file.take(LIMIT + 1).read_to_end(&mut bytes)?;
    ensure!(
        hex::encode(Sha256::digest(&bytes)) == expected.digest,
        "wrong cleanup manifest"
    );
    Ok(serde_json::from_slice(&bytes)?)
}
