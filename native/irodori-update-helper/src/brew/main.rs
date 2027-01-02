//! Private, one-shot Apple Silicon companion. Never link the selector fixture,
//! simulated launch outcomes or the rehearsal adapter into this executable.
#[path = "../control.rs"]
mod control;
#[path = "../lifecycle.rs"]
mod lifecycle;
mod mac;
mod supervisor;
mod tree;

use anyhow::{Context, Result, ensure};
use supervisor::{Paths, run};

fn main() -> Result<()> {
    let account = mac::home()?;
    ensure!(
        account.is_absolute() && account.canonicalize()? == account,
        "noncanonical account home"
    );
    let home = if cfg!(feature = "mac-trial") {
        let home = account.join("IrodoriTrial");
        control::directory(home.to_str().context("invalid trial root")?)?;
        home
    } else {
        account
    };
    // Both channels derive the checkout from the account, as in brewLayout.
    // No installation marker or process environment can select a prefix.
    let updates = home.join(".irodori-updates");
    let prefix = updates.join("homebrew");
    control::directory(updates.to_str().context("invalid update root")?)?;
    control::directory(prefix.to_str().context("invalid Homebrew prefix")?)?;
    let paths = Paths::new(home, prefix);
    ensure!(
        std::env::current_exe()? == paths.root.join("irodori-brew"),
        "wrong supervisor"
    );
    if std::env::args().nth(1).as_deref() != Some("admit") {
        let owner = rustix::process::getppid().ok_or_else(|| anyhow::anyhow!("no owner"))?;
        mac::identity(owner.as_raw_nonzero().get(), &paths.root.join("node"))?;
    }
    run(paths, mac::open)
}
