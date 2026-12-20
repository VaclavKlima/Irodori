//! Authenticate the signed offer and archive independently before parsing.
use crate::fixture::{self, Archive, Payload, Tree};
use anyhow::{Result, ensure};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const PROTOCOL: u8 = 1;
const LIFETIME_MS: u64 = 30 * 24 * 60 * 60 * 1000;

pub fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

pub type Version = [u32; 3];

pub fn version_name([major, minor, patch]: Version) -> String {
    format!("v{major}.{minor}.{patch}")
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub enum Strategy {
    Selector,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub platform: String,
    pub arch: String,
    pub runtime: String,
    pub strategy: Strategy,
    pub protocol: u8,
    pub helper: String,
}

/// Independently provisioned, never read from stdin or a downloaded package.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Installation {
    pub schema: String,
    pub installation: String,
    pub profile: String,
    pub target: Target,
    pub metadata_key: String,
    pub archive_key: String,
}

impl Installation {
    pub fn check(&self) -> Result<()> {
        let t = &self.target;
        ensure!(
            self.schema == fixture::SCHEMA
                && !self.installation.is_empty()
                && !self.profile.is_empty()
                && !t.runtime.trim().is_empty()
                && t.protocol == PROTOCOL
                && t.helper == env!("CARGO_PKG_VERSION")
                && public_key(&self.metadata_key)? != public_key(&self.archive_key)?
                && fixture::supported(t),
            "not a managed installation"
        );
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Build {
    pub version: Version,
    pub tree: Tree,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Offer {
    pub schema: String,
    pub revision: u64,
    issued: u64,
    pub expires: u64,
    installation: String,
    pub target: Target,
    pub from: Build,
    pub to: Build,
    pub archive: Archive,
}

fn public_key(key: &str) -> Result<VerifyingKey> {
    Ok(VerifyingKey::try_from(hex::decode(key)?.as_slice())?)
}

fn verify(key: &str, signature: &[u8], data: &[u8]) -> Result<()> {
    public_key(key)?.verify_strict(data, &Signature::from_slice(signature)?)?;
    Ok(())
}

impl Offer {
    // Recovery can authenticate an expired proof for identification and cleanup,
    // never to start a transaction. Freshness is checked with a new clock sample.
    pub fn authenticate(proof: &str, local: &Installation, current: &Build) -> Result<Self> {
        ensure!(proof.len() <= 16 * 1024, "oversize proof");
        let bytes = hex::decode(proof)?;
        ensure!(bytes.len() > 64, "missing proof");
        let (signature, payload) = bytes.split_at(64);
        verify(&local.metadata_key, signature, payload)?;
        let offer: Self = serde_json::from_slice(payload)?;
        ensure!(
            offer.installation == local.installation
                && offer.target == local.target
                && &offer.from == current
                && offer.to.version > current.version
                && offer.revision > 0
                && offer.issued > 0
                && offer.expires > offer.issued
                && offer.expires - offer.issued <= LIFETIME_MS,
            "unqualified upgrade"
        );
        fixture::validate(&offer)?;
        Ok(offer)
    }

    pub fn fresh(&self, now: u64) -> bool {
        (self.issued..self.expires).contains(&now)
    }

    pub fn peak(&self) -> u64 {
        // Available bytes already exclude the installed copy. Reserve room for
        // control records and directory blocks; never credit future deletions.
        (self.archive.size + self.archive.unpacked) as u64 + 128 * 1024
    }

    pub fn verify_archive(&self, local: &Installation, bytes: &[u8]) -> Result<Payload> {
        let a = &self.archive;
        ensure!(
            bytes.len() == a.size && hash(bytes) == a.sha256,
            "archive identity mismatch"
        );
        verify(&local.archive_key, &hex::decode(&a.signature)?, bytes)?;
        fixture::inspect(self, bytes)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn versions_are_stable_numeric_triples() {
        assert!([0, 3, 10] > [0, 3, 9]);
        for invalid in ["[1,2]", "[1,2,-1]", "[1,2,3,4]", "[1,2,\"3-beta\"]"] {
            assert!(serde_json::from_str::<super::Version>(invalid).is_err());
        }
    }
}
