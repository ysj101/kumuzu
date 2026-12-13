import manifestJson from "../browserAws/distribution/manifest.json";
import { distributionManifestSchema } from "../browserAws/distribution/manifestSchema.ts";

const manifest = distributionManifestSchema.parse(manifestJson);

// ブラウザ内の実行環境のために、このサイトが同じオリジンから配っているものと、そのライセンス
export const DistributionNotice = () => (
  <details className="distribution-notice">
    <summary>このサイトが配っているもの（ライセンス）</summary>
    <p className="hint">
      ブラウザ内の実行環境は、Pyodide {manifest.pyodideVersion}（MPL-2.0。CPython
      と同梱のライブラリはそれぞれのライセンス）の上で Moto を動かします。配布物の版は{" "}
      <code>{manifest.distributionVersion}</code> です。サービスのアイコンは Amazon Web Services,
      Inc. またはその関連会社の著作物・商標で、kumuzu は AWS の公式・提携の製品ではありません。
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
  </details>
);
