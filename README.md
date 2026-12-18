# kumuzu（クムズ）

kumuzuは、AWSを触り始めた人のための練習アプリです。画面上でAWSのサービスをつなぎ、送ったデータがどこに届くかを確かめられます。

**[ブラウザで試す](https://ysj101.github.io/kumuzu/)**

AWSアカウントの登録やインストールは不要です。まずは「お題を開く」から、気になるお題を選んでみましょう。

<details>
<summary>開発者向けの起動手順と資料</summary>

Node.js 24以上、pnpm、Dockerが必要です。[mise](https://mise.jdx.dev/) を使う場合は、`mise.toml` を確認してから `mise trust` と `mise install` を実行してください。

```bash
pnpm install
pnpm emulator:start
pnpm dev
```

[127.0.0.1:5173](http://127.0.0.1:5173/) を開きます。終了時は `Ctrl+C` で開発サーバーを止め、`pnpm emulator:stop` を実行します。

[仕様書](spec.md) · [ブラウザ向けPython依存の管理](docs/browser-aws-distribution.md)

</details>

---

[AWS アーキテクチャアイコン](https://aws.amazon.com/jp/architecture/icons/) は Amazon Web Services, Inc. またはその関連会社の著作物・商標です。kumuzu は AWS の公式・提携製品ではありません。
