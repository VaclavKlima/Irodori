use crate::control::MAX_CONTROL;
use crate::journal::Ticket;
use crate::package::Build;
use anyhow::{Result, ensure};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::Value;
use std::io::{self, BufRead, Write};

// Hex-encoded archive plus the JSON envelope.
const MAX_FRAME: usize = 2 * MAX_CONTROL + 1024;

// Each process accepts one request and only the messages expected in that
// conversation. EOF, an unknown field, or a negative response ends the attempt.
pub fn receive<T: DeserializeOwned>() -> Result<T> {
    read_message(io::stdin().lock())
}

fn read_message<T: DeserializeOwned>(input: impl BufRead) -> Result<T> {
    let mut line = Vec::new();
    input.take(MAX_FRAME as u64).read_until(b'\n', &mut line)?;
    ensure!(line.last() == Some(&b'\n'), "missing or oversize message");
    Ok(serde_json::from_slice(&line)?)
}

pub fn send(message: Value) -> Result<()> {
    let mut output = io::stdout().lock();
    writeln!(output, "{message}")?;
    output.flush()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub version: u8,
    pub operation: Operation,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub enum Operation {
    Inspect {
        proof: String,
    },
    Stage {
        proof: String,
        supersede: Option<String>,
    },
    Later {
        offer: String,
    },
    Discard {
        offer: String,
    },
    Watch {
        offer: String,
    },
    Recover,
    Probe,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub ticket: Ticket,
    pub action: String,
    pub exclusive: bool,
    pub idle: bool,
    pub warnings_shown: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Shutdown {
    pub ticket: Ticket,
    pub reason: String,
    pub saved: bool,
    pub retried: bool,
    pub idle: bool,
    pub drained: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hello {
    pub ticket: Ticket,
    pub build: Build,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Health {
    pub launch: Hello,
    pub grant: String,
    pub library_open: bool,
    pub workspace_restored: bool,
    pub helpers_ready: bool,
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_partial_or_oversized_frame_is_never_an_action() {
        use super::*;
        let frame = r#"{"version":1,"operation":"Recover"}"#;
        assert!(read_message::<Request>(frame.as_bytes()).is_err());
        let large = format!("{frame}{}\n", " ".repeat(MAX_FRAME));
        assert!(read_message::<Request>(large.as_bytes()).is_err());
        let request: Request = read_message(format!("{frame}\n").as_bytes()).unwrap();
        assert!(matches!(request.operation, Operation::Recover));
    }

    #[test]
    fn extension_fields_and_ambiguous_requests_are_refused() {
        use super::*;
        for frame in [
            r#"{"version":1,"operation":"Probe","root":"/"}"#,
            r#"{"version":1,"version":1,"operation":"Probe"}"#,
            r#"{"version":1,"operation":{"Stage":{"proof":"ab","key":"cd"}}}"#,
            r#"{"version":1,"operation":"Probe"} {}"#,
        ] {
            assert!(read_message::<Request>(format!("{frame}\n").as_bytes()).is_err());
        }
    }
}
