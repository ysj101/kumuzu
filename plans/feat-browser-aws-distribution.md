# Pyodide と wheel を固定して再取得を減らす（#52 / B05）

## 範囲

- 配る Python パッケージの版・SHA-256・ライセンスを一覧（`src/browserAws/distribution/manifest.json`）と lock にして、コミットする。作り直しは `pnpm browser-aws:resolve`
- `pnpm browser-aws:vendor` が一覧どおりに取得・照合し、同じオリジンの `public/browser-aws/<配布物の版>/` に置く
- Worker は npm の `pyodide` を束ねて同じオリジンから起動し、配布物の取得を版ごとの Cache Storage で包む。壊れていたら取り直し、古い版のキャッシュは消す
- `pnpm browser-aws:measure` で初回と再訪を各 3 回測る

## 対象外

- 全画面のオフライン対応
- 製品の画面からの起動（B06）

## 確かめ方

- `pnpm test` の `test_distribution_cache`
- verify-kumuzu の `aws-worker`・`distribution-cache`、`pnpm browser-aws:measure`
- 配布物の版を一時的に変えて、同じプロファイルで開き直す
