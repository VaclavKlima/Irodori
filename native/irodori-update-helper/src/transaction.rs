//! The harness supplies OS observations separately from the request channel.
use crate::control;
use crate::fixture::{ARCHIVE, Launch, Observation, observe, receive_archive};
use crate::journal::{Journal, Pending, Phase, Ticket};
use crate::package::{Installation, Offer, hash};
use crate::protocol::{Action, Health, Hello, Operation, Shutdown, receive, send};
use anyhow::{Result, ensure};
use serde_json::json;

pub struct Helper {
    pub local: Installation,
    pub state: Journal,
}

fn nonce() -> Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes)?;
    Ok(hex::encode(bytes))
}

impl Helper {
    pub fn run(&mut self, operation: Operation) -> Result<&'static str> {
        match operation {
            Operation::Inspect { proof } => self.inspect(&proof),
            Operation::Stage { proof, supersede } => self.stage(proof, supersede),
            Operation::Recover => self.recover(),
            Operation::Probe => {
                // Ordinary startup participates in this same lock.
                ensure!(
                    self.state.pending.is_none() || *self.state.phase()? == Phase::Ready,
                    "recovery required"
                );
                self.local
                    .target
                    .strategy
                    .check_active(&self.state.current)?;
                Ok("normal-launch")
            }
            Operation::Later { ref offer }
            | Operation::Discard { ref offer }
            | Operation::Watch { ref offer } => {
                ensure!(
                    *offer == self.state.digest && *self.state.phase()? == Phase::Ready,
                    "not this ready offer"
                );
                let package = self.state.offer(&self.local)?;
                let os = observe()?;
                if matches!(operation, Operation::Discard { .. }) || os.now >= package.expires {
                    return self.discard(&package);
                }
                self.before_switch(&package, os.now)?;
                if matches!(operation, Operation::Watch { .. }) {
                    self.watch(os)
                } else {
                    Ok("ready")
                }
            }
        }
    }

    fn authenticate(&self, proof: &str) -> Result<(Offer, String)> {
        let package = Offer::authenticate(proof, &self.local, &self.state.current)?;
        let digest = hash(&hex::decode(proof)?);
        ensure!(
            package.revision > self.state.revision
                || (package.revision == self.state.revision && digest == self.state.digest),
            "rollback or conflicting revision"
        );
        Ok((package, digest))
    }

    // Discovery never transfers bytes, arms a restart or stores consent. Only
    // disclose that a pending candidate is ready after revalidating it offline.
    fn inspect(&mut self, proof: &str) -> Result<&'static str> {
        let (package, digest) = self.authenticate(proof)?;
        let now = observe()?.now;
        if self.state.pending.is_some() {
            ensure!(*self.state.phase()? == Phase::Ready, "recovery required");
            let pending = self.state.offer(&self.local)?;
            if now >= pending.expires {
                self.discard(&pending)?;
            } else {
                self.before_switch(&pending, now)?;
                if self.state.digest == digest {
                    return Ok("ready");
                }
                ensure!(
                    package.to.version >= pending.to.version,
                    "older supersession"
                );
            }
        }
        ensure!(package.fresh(now), "not fresh");
        self.local
            .target
            .strategy
            .check_active(&self.state.current)?;
        Ok("available")
    }

    fn stage(&mut self, proof: String, supersede: Option<String>) -> Result<&'static str> {
        let (package, digest) = self.authenticate(&proof)?;
        let os = observe()?;
        ensure!(
            package.fresh(os.now) && os.free >= package.peak(),
            "stale or insufficient space"
        );
        let strategy = &self.local.target.strategy;
        strategy.check_active(&self.state.current)?;
        if self.state.pending.is_some() {
            ensure!(
                *self.state.phase()? == Phase::Ready
                    && supersede.as_ref() == Some(&self.state.digest)
                    && package.revision > self.state.revision,
                "pending package or recovery required"
            );
            let old = self.state.offer(&self.local)?;
            ensure!(package.to.version >= old.to.version, "older supersession");
            self.state.revision = package.revision;
            self.state.digest = digest.clone();
            self.discard(&old)?;
        } else {
            ensure!(supersede.is_none(), "stale supersession");
        }
        self.local.target.strategy.vacant(&package.to)?;
        // The rollback barrier survives cancellation, even before any transfer.
        self.state.revision = package.revision;
        self.state.digest = digest;
        self.state.save()?;
        send(json!({"event": "transfer", "offer": self.state.digest}))?;
        let Some(bytes) = receive_archive()? else {
            return Ok("cancelled");
        };
        let entries = package.verify_archive(&self.local, &bytes)?;
        self.state.unchanged()?;
        let os = observe()?;
        ensure!(
            package.fresh(os.now) && os.free >= package.peak(),
            "stale or insufficient space"
        );
        let strategy = &self.local.target.strategy;
        let (copies, dir) = strategy.reserve(&self.state.current, &package.to)?;
        // Recovery may only reclaim this slot until every file is durable.
        self.state.pending = Some(Pending {
            proof,
            phase: Phase::Removing,
            copies,
        });
        self.state.save()?;
        if let Err(error) = strategy
            .stage(dir, &bytes, &entries)
            .and_then(|_| self.check_pair(&package, false))
        {
            // Removing remains durable if residue cannot be proven to be ours.
            self.finish_cleanup(&package)?;
            return Err(error);
        }
        os.interrupt("staged");
        self.state.transition(Phase::Ready)?;
        Ok("ready")
    }

    fn check_pair(&self, package: &Offer, switched: bool) -> Result<()> {
        let strategy = &self.local.target.strategy;
        let old = &self.state.current;
        let ids = if switched {
            let [candidate, original] = strategy.pair(&package.to, old)?;
            [original, candidate]
        } else {
            strategy.pair(old, &package.to)?
        };
        ensure!(self.state.copies()? == ids, "substituted installation");
        Ok(())
    }

    fn before_switch(&self, package: &Offer, now: u64) -> Result<()> {
        ensure!(package.fresh(now), "not fresh");
        package.verify_archive(&self.local, &control::read(ARCHIVE)?)?;
        self.check_pair(package, false)
    }

    // Both the click and the shutdown reply can arrive after a long wait.
    // Refuse stale work before asking main to close, then check again at exit.
    fn recheck_handoff(&mut self, armed_at: u64, os: &Observation) -> Result<Option<Offer>> {
        self.state.unchanged()?;
        let package = self.state.offer(&self.local)?;
        if os.now >= package.expires {
            self.discard(&package)?;
            return Ok(None);
        }
        ensure!(
            (armed_at..=armed_at.saturating_add(120_000)).contains(&os.now)
                && os.free >= package.peak(),
            "stale handoff or insufficient space"
        );
        self.before_switch(&package, os.now)?;
        // Never use a sample that expired during verification.
        let after = observe()?;
        ensure!(
            (os.now..=armed_at.saturating_add(120_000)).contains(&after.now)
                && after.free >= package.peak()
                && package.fresh(after.now),
            "stale handoff or insufficient space"
        );
        self.state.unchanged()?;
        Ok(Some(package))
    }

    fn watch(&mut self, armed: Observation) -> Result<&'static str> {
        let ticket = Ticket {
            installation: self.local.installation.clone(),
            profile: self.local.profile.clone(),
            offer: self.state.digest.clone(),
            attempt: nonce()?,
            process: armed.watch(&self.state.current)?,
        };
        send(json!({"event": "armed", "ticket": ticket}))?;
        let action: Action = receive()?;
        ensure!(
            action.ticket == ticket
                && action.action == "RestartAndUpdate"
                && action.exclusive
                && action.idle
                && action.warnings_shown,
            "fresh exclusive action required"
        );
        let clicked = observe()?;
        ensure!(
            clicked.watch(&self.state.current)? == ticket.process,
            "changed process"
        );
        if self.recheck_handoff(armed.now, &clicked)?.is_none() {
            return Ok("discarded");
        }
        send(json!({"event": "drain"}))?;
        let shutdown: Shutdown = receive()?;
        ensure!(
            shutdown.ticket == ticket
                && shutdown.reason == "Update"
                && shutdown.saved
                && !shutdown.retried
                && shutdown.idle
                && shutdown.drained,
            "shutdown not confirmed"
        );
        let final_os = observe()?;
        final_os.exited(ticket.process)?;
        let Some(package) = self.recheck_handoff(armed.now, &final_os)? else {
            return Ok("discarded");
        };
        self.state.transition(Phase::Switching(ticket.clone()))?;
        final_os.interrupt("before-switch");
        self.local.target.strategy.switch(&package.to)?;
        final_os.interrupt("after-switch");
        self.launch(&package, ticket)
    }

    fn launch(&mut self, package: &Offer, ticket: Ticket) -> Result<&'static str> {
        observe()?.exited(ticket.process)?;
        self.check_pair(package, true)?;
        self.state.transition(Phase::Launching(ticket.clone()))?;
        self.local.target.strategy.check_active(&package.to)?;
        match observe()?.launch {
            Launch::Denied | Launch::Exited => {
                self.state.transition(Phase::Restoring(ticket.clone()))?;
                return self.restore(package, &ticket);
            }
            Launch::Timeout => return Ok("manual-recovery"),
            Launch::Started => {}
        }
        send(json!({"event": "starting", "ticket": ticket, "build": package.to}))?;
        let hello: Hello = receive()?;
        ensure!(
            hello.ticket == ticket && hello.build == package.to,
            "wrong launch"
        );
        self.state.unchanged()?;
        self.check_pair(package, true)?;
        observe()?.owns_launch(ticket.process, &package.to)?;
        // Neither writable store may open before this grant. No later phase
        // can initiate a restore.
        self.state.transition(Phase::Guarded(ticket.clone()))?;
        control::write_guard(&serde_json::to_vec(&ticket)?)?;
        observe()?.interrupt("guarded");
        // A receipt prepared before the grant must not retire the old build.
        let grant = nonce()?;
        send(json!({"event": "data-allowed", "grant": grant}))?;
        let health: Health = receive()?;
        ensure!(
            health.launch.ticket == ticket
                && health.launch.build == package.to
                && health.grant == grant
                && health.library_open
                && health.workspace_restored
                && health.helpers_ready,
            "not healthy"
        );
        self.state.unchanged()?;
        self.check_pair(package, true)?;
        observe()?.owns_launch(ticket.process, &package.to)?;
        self.state.transition(Phase::Healthy(ticket))?;
        observe()?.interrupt("healthy");
        self.finish_cleanup(package)
    }

    fn restore(&mut self, package: &Offer, ticket: &Ticket) -> Result<&'static str> {
        let strategy = &self.local.target.strategy;
        let os = observe()?;
        os.exited(ticket.process)?;
        self.state.unchanged()?;
        if self.check_pair(package, false).is_err() {
            self.check_pair(package, true)?;
            strategy.switch(&self.state.current)?;
            os.interrupt("restored");
            self.check_pair(package, false)?;
        }
        self.state.transition(Phase::Ready)?;
        Ok("restored")
    }

    fn discard(&mut self, package: &Offer) -> Result<&'static str> {
        self.state.transition(Phase::Removing)?;
        self.finish_cleanup(package)
    }

    fn finish_cleanup(&mut self, package: &Offer) -> Result<&'static str> {
        let healthy = matches!(self.state.phase()?, Phase::Healthy(_));
        let [old, new] = self.state.copies()?;
        let (active, active_id, retired, retired_id) = if healthy {
            (&package.to, new, &self.state.current, old)
        } else {
            ensure!(*self.state.phase()? == Phase::Removing, "not retiring");
            (&self.state.current, old, &package.to, new)
        };
        let strategy = &self.local.target.strategy;
        ensure!(
            strategy.check_active(active)? == active_id,
            "substituted active tree"
        );
        if control::exists(ARCHIVE)? {
            package.verify_archive(&self.local, &control::read(ARCHIVE)?)?;
        }
        strategy.clean(retired, retired_id)?;
        if healthy && control::exists(control::GUARD)? {
            // Only now is the previous installation gone. An interrupted
            // final journal write can still resume from Healthy.
            control::remove_control(control::GUARD)?;
        }
        self.state.current = active.clone();
        self.state.pending = None;
        self.state.save()?;
        Ok(if healthy { "healthy" } else { "discarded" })
    }

    fn recover(&mut self) -> Result<&'static str> {
        let strategy = &self.local.target.strategy;
        if self.state.pending.is_none() {
            strategy.check_active(&self.state.current)?;
            return Ok("idle");
        }
        let package = self.state.offer(&self.local)?;
        match self.state.phase()?.clone() {
            Phase::Removing | Phase::Healthy(_) => self.finish_cleanup(&package),
            Phase::Launching(_) | Phase::Guarded(_) => Ok("manual-recovery"),
            Phase::Restoring(t) => self.restore(&package, &t),
            Phase::Switching(t) if self.check_pair(&package, true).is_ok() => {
                // The old helper died after the atomic operation, before launch.
                // Re-enter independently; never replay the forward switch.
                ensure!(package.fresh(observe()?.now), "manual recovery: expired");
                package.verify_archive(&self.local, &control::read(ARCHIVE)?)?;
                self.launch(&package, t)
            }
            Phase::Switching(_) | Phase::Ready => {
                self.check_pair(&package, false)?;
                let now = observe()?.now;
                if now >= package.expires {
                    return self.discard(&package);
                }
                self.before_switch(&package, now)?;
                self.state.transition(Phase::Ready)?;
                Ok("ready")
            }
        }
    }
}
