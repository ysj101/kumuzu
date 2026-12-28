import process from "node:process";
import { readFileSync as read, writeFileSync, existsSync } from "node:fs";
import { mkdirSync } from "node:fs";
mkdirSync("host/src", { recursive: true });
const write = (path, data) => {
  if (!existsSync(path) || read(path, "utf8") !== data) writeFileSync(path, data);
};
import { execFileSync } from "node:child_process";
import { replaceOnce } from "./replaceOnce.ts";
const dir = import.meta.dirname;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const source = (path) => git("show", "HEAD:" + path);
const services = [
  "sqs-amazonsqs",
  "sns-amazonsimplenotificationservice",
  "dynamodb-dynamodb-20120810",
  "ec2-amazonec2",
].map((name) => "service-com-amazonaws-" + name);
const crates = new Set([...services, "common"]);
for (const name of crates) {
  const manifest = source("services/" + name + "/Cargo.toml").split("[dev-dependencies]")[0];
  for (const [, dep] of manifest.matchAll(/^(service-com-[\w-]+)\s*=/gm)) crates.add(dep);
}
if (process.argv.includes("--fetch"))
  git(
    "sparse-checkout",
    "set",
    "--no-cone",
    "/*",
    "!/*/",
    "/vendor/",
    "/services/*/Cargo.toml",
    ...[...crates].map((n) => "/services/" + n + "/"),
  );
for (const name of crates) {
  const path = "services/" + name + "/Cargo.toml";
  write(
    path,
    source(path)
      .replace(/\[dev-dependencies\][\s\S]*?(?=^\[)/m, "")
      .split("[dev-dependencies]")[0]
      .replaceAll('"rt-tokio", ', "")
      .replaceAll('"rt-tokio"', ""),
  );
}
write(
  "Cargo.toml",
  source("Cargo.toml")
    .replace(/members = \[[^\]]*\]/, 'members = ["host"]')
    .replace(', "rt-multi-thread"', "") + '\n[profile.release]\nopt-level="s"\nstrip=true\n',
);
write("Cargo.lock", read(dir + "/Cargo.lock", "utf8"));
write("host/src/lib.rs", read(dir + "/src/lib.rs", "utf8"));
write(
  "host/Cargo.toml",
  `[package]
name="kumuzu"
version="0.1.0"
edition="2021"
[lib]
crate-type=["cdylib"]
[dependencies]
smithy-server-runtime.workspace=true
engine.workspace=true
serde_json.workspace=true
http.workspace=true
bytes.workspace=true
tokio={workspace=true, features=["time"]}
` +
    services
      .map((s) => s.split("-")[3] + '={ package="' + s + '", path="../services/' + s + '" }')
      .join("\n"),
);
const edit = (path, fn) => write(path, fn(source(path)));
for (const name of ["server", "smithy-server-runtime", "emulator-telemetry"]) {
  edit("vendor/" + name + "/Cargo.toml", (s) =>
    s
      .replace(
        /^(reqwest|rusqlite|axum-server|rcgen|rustls|tokio-rustls|hyper-util|hyper) = .*\n/gm,
        "",
      )
      .replace('"full"', '"rt","io-util","sync","time"')
      .replace(
        /^axum = "(.*)"$/m,
        'axum = { version = "$1", default-features=false, features=["json","query","form"] }',
      ),
  );
}
// The source revision is pinned. Preserve only the in-process server API.
const lines = (s, a, b) =>
  s
    .split("\n")
    .slice(a - 1, b)
    .join("\n") + "\n";
edit(
  "vendor/server/src/lib.rs",
  (s) =>
    lines(s, 1, 7) +
    "pub mod cli { pub fn record_api_call() {} }\n" +
    lines(s, 9, 30) +
    lines(s, 37, 37) +
    lines(s, 39, 43) +
    `
pub struct TlsCertificateAuthority;
impl TlsCertificateAuthority {
 pub fn for_this_process() -> &'static Self { &Self }
}
pub struct Listeners;
impl Listeners { pub fn new() -> Self { Self } }
pub struct ResourceListener;
impl ResourceListener { pub fn authority(&self)->String { unreachable!() } }
pub trait ListenerStream: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send {}
impl<T:tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send> ListenerStream for T {}
pub type ListenerConn=Box<dyn ListenerStream>;
#[derive(Clone)]
pub struct TlsUpgrader;
impl TlsUpgrader {
 pub async fn accept(&self,_:ListenerConn,_:Option<&[u8]>)->Result<(ListenerConn,Option<Vec<u8>>),std::io::Error>{ Err(std::io::ErrorKind::Unsupported.into()) }
}
` +
    lines(s, 48, 828) +
    lines(s, 925, 962) +
    lines(s, 1022, 1131) +
    lines(s, 1433, 1982),
);
write(
  "vendor/emulator-telemetry/src/lib.rs",
  `
// No worker, persistent queue, or HTTP transport is linked in the browser.
mod config {
 #[derive(Debug, Clone, Copy, PartialEq, Eq)]
 pub enum SwitchSource { Env, ConfigFile, Api, Default, InvalidEnv, InvalidFile }
}
mod metadata;
pub mod policy;
mod types;
pub use types::*;
pub use metadata::{sanitize_request_metadata,SanitizedRequestMetadata};
pub fn recording_active()->bool {false}
pub struct TelemetryClient;
pub fn global()->Option<&'static TelemetryClient>{None}
impl TelemetryClient {pub fn begin_request(&self){} }
pub trait ModelOperation { const NAMESPACE:&'static str; const OPERATION:&'static str; }
pub struct OperationHandle;
impl OperationHandle {pub fn folded(_:&str,_:&str)->Self{Self} pub fn of<T:ModelOperation>()->Self{Self}}
#[derive(Clone, Copy)]
pub struct OperationFailure;
impl OperationFailure {pub fn classify(_:u16,_:&str)->Self{Self}}
pub fn record_generated_operation_with_handle(_:&OperationHandle,_:std::time::Duration,_:Option<OperationFailure>,_:Option<SanitizedRequestMetadata>){}
`,
);
edit(
  "services/service-com-amazonaws-cloudwatch-graniteserviceversion20100801/src/service.rs",
  (s) => s.replace(/^.*RuntimeFlavor::MultiThread.*$/m, ""),
);
// DescribeTable sleeps until a new table settles, which blocks every other call on WASI's one thread.
edit("services/service-com-amazonaws-dynamodb-dynamodb-20120810/src/state.rs", (s) =>
  replaceOnce(
    s,
    "pub const STATUS_TRANSITION: Duration = Duration::from_secs(3);",
    "pub const STATUS_TRANSITION: Duration = Duration::ZERO;",
  ),
);
// JSONata's thread and panic containment cannot run on WASI. Fail closed.
edit(
  "services/common/src/jsonata.rs",
  (s) =>
    lines(s, 1, 143) +
    lines(s, 202, 251) +
    'Err(Refused::NotEvaluated("JSONata unavailable in WASM".into()))\n}\n',
);
