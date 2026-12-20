//! Disposable version directories and harness-supplied OS observations.
use crate::control::{create, directory, exists, read, read_at, replace};
use crate::journal::Phase;
use crate::package::{Build, Offer, Strategy, Target, Version, hash, version_name};
use crate::protocol::receive;
use anyhow::{Context, Result, bail, ensure};
use rustix::fs::{self, AtFlags, Dir, Mode};
use serde::Deserialize;
use std::fs::File;
use std::os::unix::fs::MetadataExt;

pub const ENROLLMENT: &str = "fixture.json";
pub const ARCHIVE: &str = "pending.fixture";
pub const SCHEMA: &str = "irodori-disposable-install-v1";
const FILES: [(&str, u32); 4] = [
    ("build.json", 0o600),
    ("editor", 0o700),
    ("helper", 0o700),
    ("NOTICE", 0o600),
];
pub type Tree = [String; FILES.len()];
pub type Payload = Vec<Entry>;

pub fn supported(t: &Target) -> bool {
    matches!(
        (t.platform.as_str(), t.arch.as_str(), &t.strategy),
        ("bazzite" | "future-win32", "x64", Strategy::Selector)
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Archive {
    name: String,
    pub signature: String,
    pub size: usize,
    pub sha256: String,
    files: usize,
    pub unpacked: usize,
}

pub fn validate(offer: &Offer) -> Result<()> {
    let a = &offer.archive;
    ensure!(
        offer.schema == "irodori-fixture-install-v2"
            && a.name == format!("Irodori-{}.fixture", version_name(offer.to.version))
            && (1..=64 * 1024).contains(&a.size)
            && (1..=32 * 1024).contains(&a.unpacked)
            && a.files == FILES.len(),
        "unqualified fixture"
    );
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Identity {
    version: Version,
    target: Target,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    path: String,
    kind: String,
    mode: u32,
    text: String,
}

pub fn inspect(offer: &Offer, bytes: &[u8]) -> Result<Payload> {
    let entries: Vec<Entry> = serde_json::from_slice(bytes)?;
    ensure!(
        entries.len() == FILES.len()
            && entries.iter().map(|e| e.text.len()).sum::<usize>() == offer.archive.unpacked,
        "invalid expansion"
    );
    for (i, entry) in entries.iter().enumerate() {
        ensure!(
            entry.kind == "file"
                && (entry.path.as_str(), entry.mode) == FILES[i]
                && !entry.text.is_empty()
                && hash(entry.text.as_bytes()) == offer.to.tree[i],
            "unsafe or changed entry"
        );
    }
    let identity: Identity = serde_json::from_str(&entries[0].text)?;
    ensure!(
        identity.version == offer.to.version && identity.target == offer.target,
        "wrong packaged build"
    );
    Ok(entries)
}

pub fn receive_archive() -> Result<Option<Vec<u8>>> {
    #[derive(Deserialize)]
    enum Transfer {
        Cancel,
        Archive(String),
    }
    match receive()? {
        Transfer::Archive(data) => Ok(Some(hex::decode(data)?)),
        Transfer::Cancel => Ok(None),
    }
}

pub fn write_journal(bytes: &[u8], phase: Option<&Phase>) -> Result<()> {
    let os = observe()?;
    let interrupt = match phase {
        Some(Phase::Switching(_)) => os.injecting("write-switch"),
        Some(Phase::Guarded(_)) => os.injecting("write-guard"),
        Some(Phase::Healthy(_)) => os.injecting("write-health"),
        _ => false,
    };
    if interrupt {
        create(
            &directory(".")?,
            "journal.next",
            0o600,
            &bytes[..bytes.len() / 2],
        )?;
        std::process::exit(86);
    }
    replace("journal", bytes)
}

#[derive(Deserialize, PartialEq)]
enum Process {
    Live { handle: u64, version: Version },
    Exited(u64),
    Unknown,
}

#[derive(Deserialize)]
pub enum Launch {
    Started,
    Denied,
    Exited,
    Timeout,
}

/// Harness-owned stand-in for an OS observation, separate from main's channel.
/// A handle identifies one process lifetime, not a possibly reused PID.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Observation {
    pub now: u64,
    pub free: u64,
    original: Process,
    busy: Vec<Version>,
    pub launch: Launch,
    fault: Option<String>,
}

pub fn observe() -> Result<Observation> {
    Ok(serde_json::from_slice(&read("os.json")?)?)
}

impl Observation {
    fn injecting(&self, fault: &str) -> bool {
        self.fault.as_deref() == Some(fault)
    }

    pub fn interrupt(&self, point: &str) {
        if self.injecting(point) {
            std::process::exit(86);
        }
    }

    pub fn watch(&self, current: &Build) -> Result<u64> {
        match self.original {
            Process::Live { handle, version }
                if version == current.version && handle != 0 && self.busy.is_empty() =>
            {
                Ok(handle)
            }
            _ => bail!("cannot watch original editor"),
        }
    }

    pub fn exited(&self, handle: u64) -> Result<()> {
        ensure!(
            self.original == Process::Exited(handle) && self.busy.is_empty(),
            "exit or exclusive ownership unconfirmed"
        );
        Ok(())
    }

    pub fn owns_launch(&self, handle: u64, build: &Build) -> Result<()> {
        ensure!(
            self.original == Process::Exited(handle) && self.busy == [build.version],
            "expected editor does not own the installation"
        );
        Ok(())
    }

    fn unused(&self, version: Version) -> Result<()> {
        ensure!(
            !matches!(self.original, Process::Unknown)
                && !matches!(self.original, Process::Live {version: v, ..} if v == version)
                && !self.busy.contains(&version),
            "copy may be in use"
        );
        Ok(())
    }
}

fn check_tree(name: &str, build: &Build, partial: bool) -> Result<(File, Vec<String>)> {
    let dir = directory(name)?;
    let mut names = vec![];
    for entry in Dir::read_from(&dir)? {
        let entry = entry?;
        let name = entry.file_name().to_str()?;
        if matches!(name, "." | "..") {
            continue;
        }
        let i = FILES
            .iter()
            .position(|(n, _)| *n == name)
            .context("unowned file")?;
        ensure!(
            hash(&read_at(&dir, name, FILES[i].1)?) == build.tree[i],
            "changed tree"
        );
        names.push(name.to_owned());
    }
    ensure!(partial || names.len() == FILES.len(), "incomplete tree");
    Ok((dir, names))
}

impl Strategy {
    pub fn check_active(&self, build: &Build) -> Result<u64> {
        let name = version_name(build.version);
        ensure!(read("current")? == name.as_bytes(), "wrong selector");
        let (dir, _) = check_tree(&name, build, false)?;
        Ok(dir.metadata()?.ino())
    }

    pub fn pair(&self, active: &Build, other: &Build) -> Result<[u64; 2]> {
        let id = self.check_active(active)?;
        let (dir, _) = check_tree(&version_name(other.version), other, false)?;
        Ok([id, dir.metadata()?.ino()])
    }

    pub fn vacant(&self, to: &Build) -> Result<()> {
        let name = version_name(to.version);
        ensure!(!exists(ARCHIVE)? && !exists(&name)?, "occupied staging");
        observe()?.unused(to.version)
    }

    pub fn reserve(&self, current: &Build, to: &Build) -> Result<([u64; 2], File)> {
        let original = self.check_active(current)?;
        self.vacant(to)?;
        let name = version_name(to.version);
        let root = directory(".")?;
        fs::mkdirat(&root, &name, Mode::RWXU)?;
        let dir = directory(&name)?;
        root.sync_all()?;
        Ok(([original, dir.metadata()?.ino()], dir))
    }

    pub fn stage(&self, dir: File, bytes: &[u8], entries: &[Entry]) -> Result<()> {
        let root = directory(".")?;
        create(&root, ARCHIVE, 0o600, bytes)?;
        for ((file, mode), entry) in FILES.iter().zip(entries) {
            create(&dir, file, *mode, entry.text.as_bytes())?;
        }
        dir.sync_all()?;
        root.sync_all()?;
        Ok(())
    }

    pub fn switch(&self, to: &Build) -> Result<()> {
        replace("current", version_name(to.version).as_bytes())
    }

    pub fn clean(&self, retired: &Build, expected: u64) -> Result<()> {
        let name = version_name(retired.version);
        let os = observe()?;
        os.unused(retired.version)?;
        if exists(&name)? {
            let (dir, names) = check_tree(&name, retired, true)?;
            ensure!(dir.metadata()?.ino() == expected, "substituted directory");
            for file in names {
                fs::unlinkat(&dir, file.as_str(), AtFlags::empty())?;
                ensure!(!os.injecting("cleanup"), "simulated cleanup failure");
            }
            dir.sync_all()?;
            std::fs::remove_dir(&name)?;
        }
        if exists(ARCHIVE)? {
            std::fs::remove_file(ARCHIVE)?;
        }
        directory(".")?.sync_all()?;
        Ok(())
    }
}
