import { useWasm } from "../browserAws/engine.ts";
import { createRoot } from "react-dom/client";
import { Brand } from "./Workshop.tsx";
import "./styles.css";
import "./licenses.css";
import manifestJson from "../browserAws/distribution/manifest.json";
import { distributionManifestSchema } from "../browserAws/distribution/manifestSchema.ts";

const manifest = distributionManifestSchema.parse(manifestJson);

const certifi = manifest.packages.find((pkg) => pkg.name === "certifi");
const root = document.getElementById("root");
if (!root) throw new Error("licenses.html に #root がありません");

createRoot(root).render(
  <div className="licenses">
    <header>
      <Brand onHome={() => window.location.assign("./")} />
      <a href="./">← トップに戻る</a>
    </header>
    <main>
      <h1>ライセンス</h1>
      <p>KUZUMU がブラウザに配信するソフトウェアの著作権表示とライセンスを確認できます。</p>
      <ul>
        {useWasm ? (
          <li>
            <a href="./browser-aws/wasm-licenses.txt">
              AWS Emulator・Rust のライセンスと著作権表示
            </a>
          </li>
        ) : (
          <li>
            <a href="./python-licenses.txt">Python・Pyodide のライセンスと著作権表示</a>
          </li>
        )}
        {import.meta.env.PROD && (
          <li>
            <a href="./javascript-licenses.txt">JavaScript のライセンスと著作権表示</a>
          </li>
        )}
      </ul>
      <h2>AWS サービスのアイコン</h2>
      <p>
        サービスのアイコンは Amazon Web Services, Inc. またはその関連会社の著作物・商標です。KUZUMU
        は AWS の公式製品ではなく、AWS との提携関係もありません。
      </p>
      <h2>ブラウザ内の実行環境</h2>
      {useWasm ? (
        <p>
          <a href="https://github.com/aws/aws-emulator/tree/813af480bf7f16d5418b64e4f5644a74a7da11c5">
            AWS Emulator 813af480
          </a>
          （CC0-1.0、共通部は Apache-2.0）をブラウザ用に変更し、WASM として実行します。
        </p>
      ) : (
        <>
          {" "}
          <p>
            Pyodide {manifest.pyodideVersion} 上で Moto を実行します。MPL-2.0
            の対象となるソースコードは、
            <a href={`https://github.com/pyodide/pyodide/tree/${manifest.pyodideVersion}`}>
              Pyodide のリポジトリ
            </a>
            {certifi && (
              <>
                と
                <a href={`https://pypi.org/project/certifi/${certifi.version}/#files`}>
                  certifi の配布ページ
                </a>
              </>
            )}
            から入手できます。
          </p>
          <p className="hint">
            配布版 <code>{manifest.distributionVersion}</code>
          </p>
          <table className="distribution-table">
            <thead>
              <tr>
                <th scope="col">パッケージ</th>
                <th scope="col">版</th>
                <th scope="col">ライセンス</th>
              </tr>
            </thead>
            <tbody>
              {manifest.packages.map(({ name, version, license }) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{version}</td>
                  <td>{license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  </div>,
);
