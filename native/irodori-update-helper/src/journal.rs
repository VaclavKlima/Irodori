use crate::package::{Build, Installation, Offer, PROTOCOL, hash, version_name};
use crate::{control, fixture};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Ticket {
    pub installation: String,
    pub profile: String,
    pub offer: String,
    pub attempt: String,
    pub process: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub enum Phase {
    Removing,
    Ready,
    Switching(Ticket),
    Launching(Ticket),
    Restoring(Ticket),
    Guarded(Ticket),
    Healthy(Ticket),
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Pending {
    pub proof: String,
    pub phase: Phase,
    // Same-volume directory identities, in original/candidate order. Even a
    // byte-identical directory substituted after staging is not ours to delete.
    pub copies: [u64; 2],
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Journal {
    version: u8,
    owner: String,
    pub current: Build,
    pub revision: u64,
    pub digest: String,
    pub pending: Option<Pending>,
}

impl Journal {
    pub fn load() -> Result<Self> {
        let bytes = control::read("journal")?;
        let mut parts = bytes.splitn(3, |b| *b == b'\n');
        ensure!(parts.next() == Some(b"IRODORI1"), "unknown journal");
        let checksum = parts.next().context("missing checksum")?;
        let record = parts.next().context("missing record")?;
        ensure!(hash(record).as_bytes() == checksum, "damaged journal");
        let journal: Self = serde_json::from_slice(record)?;
        ensure!(
            journal.version == PROTOCOL
                && journal.owner == hash(&control::read(fixture::ENROLLMENT)?),
            "wrong installation"
        );
        // A valid but stale pre-migration snapshot must not turn a later
        // launch denial into permission to reopen changed data on the old build.
        if control::exists(control::GUARD)? {
            let Some(Phase::Guarded(ticket) | Phase::Healthy(ticket)) =
                journal.pending.as_ref().map(|p| &p.phase)
            else {
                bail!("conflicting data guard");
            };
            ensure!(
                control::read(control::GUARD)? == serde_json::to_vec(ticket)?,
                "wrong data guard"
            );
        } else {
            ensure!(
                !matches!(journal.phase(), Ok(Phase::Guarded(_))),
                "missing data guard"
            );
        }
        Ok(journal)
    }

    pub fn unchanged(&self) -> Result<()> {
        ensure!(Self::load()? == *self, "changed journal");
        Ok(())
    }

    // Never use scratch contents as instructions. Only remove a private,
    // recognized write for this installation; unknown residue is ambiguous.
    pub fn reconcile_scratch(&self, local: &Installation) -> Result<()> {
        if control::exists("journal.next")? {
            let bytes = control::read("journal.next")?;
            let mut parts = bytes.splitn(3, |b| *b == b'\n');
            let prefix = format!(r#"{{"version":{},"owner":"{}","#, PROTOCOL, self.owner);
            ensure!(
                parts.next() == Some(b"IRODORI1")
                    && parts.next().is_some_and(|p| p.len() == 64)
                    && parts
                        .next()
                        .is_some_and(|p| p.starts_with(prefix.as_bytes())),
                "unknown journal residue"
            );
            control::remove_control("journal.next")?;
        }
        if control::exists("current.next")? {
            let expected = match self.phase()? {
                Phase::Switching(_) => self.offer(local)?.to.version,
                Phase::Restoring(_) => self.current.version,
                _ => bail!("unexpected selector residue"),
            };
            ensure!(
                control::read("current.next")? == version_name(expected).as_bytes(),
                "unknown selector residue"
            );
            control::remove_control("current.next")?;
        }
        Ok(())
    }

    pub fn save(&self) -> Result<()> {
        let record = serde_json::to_string(self)?;
        let bytes = format!("IRODORI1\n{}\n{record}", hash(record.as_bytes()));
        ensure!(bytes.len() <= control::MAX_CONTROL, "oversize journal");
        fixture::write_journal(bytes.as_bytes(), self.phase().ok())
    }

    pub fn phase(&self) -> Result<&Phase> {
        Ok(&self.pending.as_ref().context("no pending package")?.phase)
    }

    pub fn copies(&self) -> Result<[u64; 2]> {
        Ok(self.pending.as_ref().context("missing staging")?.copies)
    }

    pub fn transition(&mut self, phase: Phase) -> Result<()> {
        self.pending.as_mut().context("no pending package")?.phase = phase;
        self.save()
    }

    pub fn offer(&self, local: &Installation) -> Result<Offer> {
        let pending = self.pending.as_ref().context("no pending package")?;
        let offer = Offer::authenticate(&pending.proof, local, &self.current)?;
        let digest = hash(&hex::decode(&pending.proof)?);
        ensure!(
            (self.revision == offer.revision && self.digest == digest)
                || (pending.phase == Phase::Removing && self.revision > offer.revision),
            "stale proof"
        );
        match &pending.phase {
            Phase::Switching(t)
            | Phase::Launching(t)
            | Phase::Restoring(t)
            | Phase::Guarded(t)
            | Phase::Healthy(t) => {
                ensure!(
                    t.installation == local.installation
                        && t.profile == local.profile
                        && t.offer == digest
                        && t.process != 0
                        && t.attempt.len() == 32,
                    "wrong transaction"
                );
            }
            Phase::Removing | Phase::Ready => {}
        }
        Ok(offer)
    }
}
