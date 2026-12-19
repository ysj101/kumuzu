#!/usr/bin/env bash
set -euo pipefail
revision=813af480bf7f16d5418b64e4f5644a74a7da11c5
case "$(uname -sm)" in
  'Darwin arm64') platform=arm64-macos; digest=9c59398106b417f8f14913380fdf0097a8cc0ff4af9eb3ce0065a859e88d49e9 ;;
  'Linux x86_64') platform=x86_64-linux; digest=b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4 ;;
  *) echo "Unsupported WASI SDK host" >&2; exit 1 ;;
esac
rustup toolchain install 1.100.0 --profile minimal --target wasm32-wasip1
mkdir -p .kumuzu
cd .kumuzu
if ! test -f sdk.tgz; then
 curl -fLsS --retry 3 "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-$platform.tar.gz" -o sdk.tgz
fi
echo "$digest  sdk.tgz" | shasum -a 256 -c -
mkdir -p sdk
tar -xzf sdk.tgz --strip-components 1 -C sdk
if ! test -d upstream/.git; then
 git init upstream
 git -C upstream remote add origin https://github.com/aws/aws-emulator.git
 git -C upstream config remote.origin.promisor true
 git -C upstream config remote.origin.partialclonefilter blob:none
 git -C upstream fetch --depth 1 --filter=blob:none origin "$revision"
 git -C upstream sparse-checkout set --no-cone '/*' '!/*/' '/services/*/Cargo.toml'
 git -C upstream checkout --detach "$revision"
fi
cd upstream
test "$(git rev-parse HEAD)" = "$revision"
node ../../wasm/prepare.mjs --fetch
