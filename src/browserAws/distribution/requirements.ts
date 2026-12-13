// Moto をブラウザで動かすのに要るもの。版を変えたら scripts/browserAws/resolveDistribution.ts で解決し直す
export const PYODIDE_PACKAGES = ["cryptography", "pyyaml", "markupsafe", "ssl"];
export const PYPI_REQUIREMENTS = [
  "moto==5.2.7",
  "flask",
  "flask-cors",
  "py-partiql-parser==0.6.3",
  "docker",
];
// npm の pyodide に含まれる、起動に要るファイル。pyodide.mjs は Worker に束ねる
export const CORE_FILE_NAMES = ["pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip"];

// パッケージのメタデータを持たないもの。Pyodide が配る共有ライブラリと標準ライブラリの切り出し
export const LICENSES_WITHOUT_METADATA: Record<string, string> = {
  libopenssl: "OpenSSL License / SSLeay License（OpenSSL 1.1.1）",
  ssl: "PSF-2.0（CPython 標準ライブラリ）",
};
