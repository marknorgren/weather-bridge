//! Process lifecycle of `weather-bridge mcp`. Initialization, tool discovery and city search
//! never reach NWS, so these tests need no fixture server.
#![cfg(unix)]
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, Command, ExitStatus, Stdio},
    sync::mpsc::{Receiver, channel},
    thread,
    time::{Duration, Instant},
};

/// Longest wait for one response, or for the process to exit after stdin closes.
const WAIT: Duration = Duration::from_secs(10);
/// An idle server has nothing to drain, so a signal must stop it well inside this time.
const PROMPT: Duration = Duration::from_secs(3);

/// A running stdio server. Dropping it kills and reaps the process, so a failed assertion
/// never leaves one behind.
struct Server {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
}
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Server {
    fn initialized() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_weather-bridge"))
            .arg("mcp")
            .env("RUST_LOG", "off")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("binary runs");
        let stdout = BufReader::new(child.stdout.take().unwrap());
        let (sender, lines) = channel();
        // Ends at stdout EOF, which `Drop` guarantees by killing the process.
        thread::spawn(move || {
            for line in stdout.lines().map_while(Result::ok) {
                if sender.send(line).is_err() {
                    break;
                }
            }
        });
        let mut server = Self {
            stdin: child.stdin.take(),
            child,
            lines,
        };
        server.send(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "lifecycle-test", "version": "1"},
            },
        }));
        let init = server.message();
        assert!(init["id"] == 1 && init["result"].is_object(), "{init}");
        server.send(json!({"jsonrpc": "2.0", "method": "notifications/initialized"}));
        server
    }
    fn send(&mut self, message: Value) {
        let stdin = self.stdin.as_mut().expect("stdin is open");
        writeln!(stdin, "{message}").unwrap();
        stdin.flush().unwrap();
    }
    fn message(&self) -> Value {
        let line = self.lines.recv_timeout(WAIT).expect("a response in time");
        serde_json::from_str(&line).expect("stdout carries only JSON messages")
    }
    fn signal(&self, name: &str) {
        let status = Command::new("/bin/kill")
            .args(["-s", name, &self.child.id().to_string()])
            .status()
            .expect("kill runs");
        assert!(status.success());
    }
    fn exit_within(&mut self, limit: Duration) -> Option<ExitStatus> {
        let deadline = Instant::now() + limit;
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                return Some(status);
            }
            if Instant::now() >= deadline {
                return None;
            }
            thread::sleep(Duration::from_millis(20));
        }
    }
}

fn stops_with_stdin_open(signal: &str) {
    let mut server = Server::initialized();
    server.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}));
    let tools = server.message();
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 4);
    server.signal(signal);
    let status = server
        .exit_within(PROMPT)
        .unwrap_or_else(|| panic!("still running {PROMPT:?} after SIG{signal}"));
    assert!(server.stdin.is_some(), "stdin must stay open throughout");
    assert_eq!(status.code(), Some(0), "SIG{signal}: {status}");
}

#[test]
fn sigterm_stops_the_server_while_the_client_keeps_stdin_open() {
    stops_with_stdin_open("TERM");
}

#[test]
fn interrupt_stops_the_server_while_the_client_keeps_stdin_open() {
    stops_with_stdin_open("INT");
}

#[test]
fn stdin_eof_still_answers_pending_requests_and_exits_0() {
    let mut server = Server::initialized();
    server.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}));
    server.send(json!({
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {"name": "search_cities", "arguments": {"query": "Seattle, WA"}},
    }));
    drop(server.stdin.take());
    // Responses can arrive in either order.
    let mut ids = Vec::new();
    for _ in 0..2 {
        let message = server.message();
        assert!(message["result"].is_object(), "{message}");
        ids.push(message["id"].as_u64().unwrap());
    }
    ids.sort();
    assert_eq!(ids, [2, 3]);
    let status = server.exit_within(WAIT).expect("exits after stdin EOF");
    assert_eq!(status.code(), Some(0), "{status}");
}
