import { createRoot } from "react-dom/client";
import { Brand } from "./Workshop.tsx";
import "./styles.css";
import "./licenses.css";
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
        <li>
          <a href="./browser-aws/wasm-licenses.txt">AWS Emulator・Rust のライセンスと著作権表示</a>
        </li>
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
      <p>
        <a href="https://github.com/aws/aws-emulator/tree/813af480bf7f16d5418b64e4f5644a74a7da11c5">
          AWS Emulator 813af480
        </a>
        （CC0-1.0、共通部は Apache-2.0）をブラウザ用に変更し、WASM として実行します。
      </p>
    </main>
  </div>,
);
