//! Offline fixture executable only. No application or renderer entry point.
#![forbid(unsafe_code)]

mod control;
mod fixture;
mod journal;
mod package;
mod protocol;
mod transaction;

use anyhow::{Result, ensure};
use journal::Journal;
use package::{Installation, PROTOCOL};
use protocol::{Request, receive, send};
use serde_json::json;
use transaction::Helper;

fn main() -> Result<()> {
    ensure!(
        std::env::args().skip(1).eq(["--fixture-v1"]),
        "fixture mode only"
    );
    let request: Request = receive()?;
    ensure!(request.version == PROTOCOL, "unknown protocol");
    let _lock = control::lock("fixture.lock")?;
    let local: Installation = serde_json::from_slice(&control::read(fixture::ENROLLMENT)?)?;
    local.check()?;
    let state = Journal::load()?;
    state.reconcile_scratch(&local)?;
    let event = Helper { local, state }.run(request.operation)?;
    send(json!({"event": event}))
}
