set -eu
cd .kumuzu/upstream
export CC_wasm32_wasip1="$PWD/../sdk/bin/clang"
export AR_wasm32_wasip1="$PWD/../sdk/bin/llvm-ar"
export CFLAGS_wasm32_wasip1="--sysroot=$PWD/../sdk/share/wasi-sysroot -D_WASI_EMULATED_PROCESS_CLOCKS"
node ../../wasm/prepare.mjs
cargo +1.100.0 build --locked -p kumuzu --release --target wasm32-wasip1
file=target/wasm32-wasip1/release/kumuzu.wasm
digest=$(shasum -a 256 "$file" | cut -d' ' -f1)
mkdir -p ../../public/browser-aws
cp "$file" "../../public/browser-aws/$digest.wasm"
echo "$digest" > ../wasm.sha256
node ../../wasm/notices.mjs
