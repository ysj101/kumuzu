# ブラウザ内の AWS の配布物

ブラウザ内の実行環境は、Moto を Pyodide（ブラウザで動く CPython）の上で動かす。そのために配る Python の配布物を、版・SHA-256・ライセンスとともに [src/browserAws/distribution/manifest.json](../src/browserAws/distribution/manifest.json) に記録し、同じオリジンの `browser-aws/<配布物の版>/` から配る。第三者の CDN や PyPI へは、ページを開いた人のブラウザからは取りに行かない。

## uv と Pyodide の分担

リポジトリ直下で `mise install` を実行し、mise を有効にする。依存更新時には `uv pip compile` が Pyodide の Python 版と [wasm32-pyodide2025](https://docs.astral.sh/uv/reference/cli/#uv-pip-compile--python-platform) を指定して wheel だけを解決する。既存の Pyodide 由来の純 Python パッケージは npm 同梱の lock の版に合わせる。PyPI 由来の間接依存は更新されることがあるので差分を確認する。

現行の配布物では uv が 23 件を解決する。Pyodide 版 cryptography の wheel は cffi 2 以上を要求するが、実際の Pyodide には 1.17.1 が組み込まれている。このためバイナリと標準ライブラリは Pyodide の依存情報に従う。cffi が使う pycparser も Pyodide 側で入る。Pyodide の ABI（バイナリ互換性の規格）を更新するときは [uv.ts](../scripts/browserAws/uv.ts) の対象と除外一覧を見直す。

版の記録先は既存の manifest と Pyodide の lock に統一する。更新時には uv の解決結果と実際のインストール結果を照合してから書き出す。既存の配布物は `pnpm browser-aws:vendor` の後に `pnpm browser-aws:check-uv` で検証できる。CI でも同じ手順で取得済みの wheel だけを使い、PyPI の全パッケージと uv の解決した版の一致を確認する。

## 仕組み

| 場面 | すること |
|---|---|
| 依存の版を上げる | `pnpm browser-aws:resolve <新しい配布物の版>`。uv で [requirements.ts](../src/browserAws/distribution/requirements.ts) を解決し、固定した版を Node 上の Pyodide に入れて `micropip.freeze()` の結果から一覧と `pyodide-lock.json` を作り直す。結果をコミットする |
| 配布物を揃える | `pnpm browser-aws:vendor`。一覧のとおりに Pyodide の配布元と PyPI から取得し、SHA-256 を照合して `public/browser-aws/<配布物の版>/` に置く（Git には入れない）。起動に要る `pyodide.asm.js`・`pyodide.asm.wasm`・`python_stdlib.zip` は npm の `pyodide` から写し、これも照合する。既にハッシュの合うものは取り直さず、別の版の置き場は外す |
| ブラウザで起動する | Worker は npm の `pyodide` を束ねたものから起動し、配布物を `browser-aws/<配布物の版>/` から読む。配布物の取得は、版ごとの Cache Storage（`kumuzu-browser-aws-<配布物の版>`）で包む。キャッシュにあればハッシュを確かめて渡し、合わなければ捨てて取り直す。取得したものもハッシュを確かめてから保存する。別の版のキャッシュは起動時に消す |
| 測る | `pnpm dev:web` を起動してから `pnpm browser-aws:measure`。新しいブラウザ文脈での初回と、同じ文脈での再訪を各 3 回開き、準備完了までの時間・転送量・大きなファイルの再転送の回数を表にする |

配布物の版（`distributionVersion`）を変えると、置き場の URL とキャッシュの名前が変わるので、ブラウザは新しい版を取得して起動し、古い版のキャッシュを消す。全画面のオフライン対応はしていない（画面の JavaScript はブラウザの通常のキャッシュに任せる）。

## 配る Python パッケージとライセンス

`pyodide` は Pyodide の配布元（jsDelivr）から、`pypi` は PyPI から取得する。ライセンスは各パッケージのメタデータ（SPDX 表記、無ければ分類）から読んだもの。`libopenssl` と `ssl` はメタデータを持たないので、出所から補った。

| パッケージ | 版 | 取得元 | ライセンス |
|---|---|---|---|
| blinker | 1.9.0 | pypi | MIT License |
| boto3 | 1.44.23 | pypi | Apache-2.0 |
| botocore | 1.44.23 | pypi | Apache-2.0 |
| certifi | 2026.1.4 | pyodide | Mozilla Public License 2.0 (MPL 2.0) |
| cffi | 1.17.1 | pyodide | MIT License |
| charset-normalizer | 3.4.4 | pyodide | MIT |
| click | 8.3.1 | pyodide | BSD-3-Clause |
| cryptography | 46.0.3 | pyodide | Apache-2.0 OR BSD-3-Clause |
| docker | 7.2.0 | pypi | Apache-2.0 |
| Flask | 3.1.3 | pypi | BSD-3-Clause |
| flask-cors | 6.0.5 | pypi | MIT |
| idna | 3.10 | pyodide | BSD License |
| itsdangerous | 2.2.0 | pypi | BSD License |
| Jinja2 | 3.1.6 | pyodide | BSD License |
| jmespath | 1.1.0 | pypi | MIT License |
| libopenssl | 1.1.1w | pyodide | OpenSSL License / SSLeay License（OpenSSL 1.1.1） |
| MarkupSafe | 3.0.2 | pyodide | BSD License |
| moto | 5.2.7 | pypi | Apache-2.0 |
| py-partiql-parser | 0.6.3 | pypi | MIT |
| pycparser | 2.22 | pyodide | BSD License |
| python-dateutil | 2.9.0.post0 | pyodide | BSD License, Apache Software License |
| pyyaml | 6.0.2 | pyodide | MIT License |
| requests | 2.32.4 | pyodide | Apache Software License |
| responses | 0.26.3 | pypi | Apache-2.0 |
| s3transfer | 0.19.3 | pypi | Apache Software License |
| six | 1.17.0 | pyodide | MIT License |
| ssl | 1.0.0 | pyodide | PSF-2.0（CPython 標準ライブラリ） |
| urllib3 | 2.5.0 | pyodide | MIT |
| Werkzeug | 3.1.9 | pypi | BSD-3-Clause |
| xmltodict | 1.1.1 | pypi | MIT |

Pyodide 本体（`pyodide.asm.*`、`python_stdlib.zip`）は MPL-2.0 で、CPython と同梱のライブラリのライセンスは Pyodide の配布物に従う。

## ライセンスページの更新

トップページのフッターから `licenses.html` を開ける。JavaScript のライセンスは Vite がビルド時に `javascript-licenses.txt` に出力する。開発サーバーではこのファイルへのリンクは表示しない。

Python の配布物を更新したら、`pnpm browser-aws:vendor` の後に `python3 scripts/browserAws/licenses.py` を実行し、`public/python-licenses.txt` の差分を確認してコミットする。スクリプトは wheel に入っているライセンスと NOTICE などを集める。Pyodide、CPython、OpenSSL、flask-cors は配布版に対応する公式リポジトリから取得する。ハッシュが変わった場合は原文と対象バージョンを確認してから更新する。
