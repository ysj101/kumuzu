import {
  isEc2Instance,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type { LocatedServer } from "../../domain/privateDatabase/readBack.ts";
import { RunIcon } from "../RunIcon.tsx";
import { ReachabilityForm } from "./ReachabilityForm.tsx";
import { shownVerdictOf, type ShownVerdict } from "./reachabilityView.ts";
import {
  applyFailureOf,
  configurationVersionOf,
  labelIn,
  serverFactsOf,
  type ReadBackRecord,
  type ServerFact,
} from "./readBackHistory.ts";
import type { ReadBackHistory } from "./useReadBackHistory.ts";
import { useRequestAfterApply } from "./useRequestAfterApply.ts";

const RouteEvidence = ({ internetRoute }: { internetRoute: LocatedServer["internetRoute"] }) => {
  switch (internetRoute.state) {
    case "active":
      return (
        <>
          0.0.0.0/0 → <code>{internetRoute.internetGatewayResourceId}</code> がある
        </>
      );
    case "blackhole":
      return (
        <>
          0.0.0.0/0 → <code>{internetRoute.internetGatewayResourceId}</code> はあるが、状態は
          blackhole（送り先のゲートウェイが VPC に付いていない）
        </>
      );
    case "absent":
      return "0.0.0.0/0 の経路は無い";
  }
};

const Evidence = ({ readBack }: { readBack: LocatedServer }) => {
  const { routeTable, internetRoute } = readBack;
  const table = <code>{routeTable.resourceId}</code>;
  const where =
    routeTable.association === "subnet" ? (
      <>サブネットに関連付けた経路表 {table} に、</>
    ) : (
      <>サブネットに関連付けた経路表は無いので、VPC のメイン経路表 {table} を使う。その経路表に、</>
    );
  return (
    <>
      {where}
      <RouteEvidence internetRoute={internetRoute} />
    </>
  );
};

const ServerFactView = ({
  fact,
  configuration,
}: {
  fact: ServerFact;
  configuration: PrivateDatabaseConfiguration;
}) => {
  const { readBack } = fact;
  if (readBack.status === "unread") {
    return (
      <li className="read-back-server" data-route="unread" aria-label={fact.label}>
        <p className="read-back-server-head">
          <strong>{fact.label}</strong>
        </p>
        <p className="fact fact-failed">読み戻せませんでした：{readBack.reason}</p>
      </li>
    );
  }
  const routed = readBack.internetRoute.state === "active";
  return (
    <li
      className="read-back-server"
      data-route={routed ? "present" : "absent"}
      aria-label={fact.label}
    >
      <p className="read-back-server-head">
        <strong>{fact.label}</strong>
        <span className="read-back-subnet">
          {labelIn(configuration, readBack.subnet.elementId)}
        </span>
      </p>
      <p className="read-back-route-line">
        インターネットへの経路{" "}
        <strong className="read-back-route">{routed ? "あり" : "なし"}</strong>
      </p>
      <details className="read-back-details">
        <summary>経路の根拠</summary>
        <dl className="read-back-facts">
          <div>
            <dt>インスタンス</dt>
            <dd>
              <code>{readBack.instanceResourceId}</code>
            </dd>
          </div>
          <div>
            <dt>所属サブネット</dt>
            <dd>
              <code>{readBack.subnet.resourceId}</code>
            </dd>
          </div>
          <div>
            <dt>0.0.0.0/0 → インターネットゲートウェイ</dt>
            <dd className="read-back-evidence">
              <Evidence readBack={readBack} />
            </dd>
          </div>
        </dl>
      </details>
    </li>
  );
};

const VerdictView = ({ shown }: { shown: ShownVerdict }) => (
  <li
    className="reachability-verdict"
    data-status={shown.status}
    aria-label={`${shown.route} の判断`}
  >
    <p className="reachability-verdict-head">
      <strong className="reachability-route">{shown.route}</strong>
      <span className="reachability-status">{shown.statusLabel}</span>
    </p>
    {shown.reason !== null && <p className="fact fact-failed">{shown.reason}</p>}
    {shown.stages.length > 0 && (
      <details className="read-back-details">
        <summary>確認項目</summary>
        <ul className="reachability-stages">
          {shown.stages.map(({ check, label, met, detail }) => (
            <li key={check} data-met={met}>
              <span className="reachability-stage">{label}</span>
              <span className="reachability-stage-detail">{detail}</span>
            </li>
          ))}
        </ul>
      </details>
    )}
  </li>
);

const ReadBackEntry = ({ record, current }: { record: ReadBackRecord; current: boolean }) => {
  const applyFailure = applyFailureOf(record);
  return (
    <li
      className="read-back-entry"
      data-current={current || undefined}
      aria-label={`${record.order} 回目の結果（構成 ${record.version}）`}
    >
      <p className="read-back-entry-head">
        <span className="read-back-version">構成 {record.version}</span>
        <span>
          {current ? "今の構成" : "前の構成"}
          {record.verdicts.length === 3 ? "・3組の確認" : ""}
        </span>
        <span className="read-back-order">{record.order} 回目</span>
      </p>
      {applyFailure !== null && (
        <p className="fact fact-failed">反映が終わりませんでした：{applyFailure}</p>
      )}
      {record.verdicts.length > 0 && (
        <ul className="reachability-verdicts">
          {record.verdicts.map((verdict, index) => {
            const shown = shownVerdictOf(record.configuration, verdict);
            return <VerdictView key={index} shown={shown} />;
          })}
        </ul>
      )}
      <ul className="read-back-servers">
        {serverFactsOf(record).map((fact) => (
          <ServerFactView key={fact.elementId} fact={fact} configuration={record.configuration} />
        ))}
      </ul>
    </li>
  );
};

const unavailableReasonOf = (
  configuration: PrivateDatabaseConfiguration,
  environmentReady: boolean,
): string | null => {
  if (!configuration.elements.some(isEc2Instance)) {
    return "EC2 インスタンスを置くと調べられます";
  }
  return environmentReady ? null : "実行環境の準備ができると調べられます";
};

type ReadBackPanelProps = {
  configuration: PrivateDatabaseConfiguration;
  history: ReadBackHistory;
  environmentReady: boolean;
  applying: boolean;
};

// 通信は流さない。所属と経路はエミュレーターから読み戻し、届くかどうかはその設定から判断する
export const ReadBackPanel = ({
  configuration,
  history,
  environmentReady,
  applying,
}: ReadBackPanelProps) => {
  const { records, pending, requestError, readBack, checkReachability } = history;
  const currentVersion = configurationVersionOf(records, configuration);
  const unavailable = unavailableReasonOf(configuration, environmentReady);
  const readCurrent = records.some(({ version }) => version === currentVersion);
  const { waiting, requestAfterApply } = useRequestAfterApply(applying, () => {
    if (unavailable === null) void readBack(configuration);
  });

  return (
    <section className="run-area read-back-area" aria-label="所属と経路">
      <section className="run-section" aria-labelledby="read-back-heading">
        <h2 id="read-back-heading">
          <RunIcon name="observe" />
          所属と経路を調べる
        </h2>
        <p className="hint">
          構成を反映してから、エミュレーターが持つ各サーバーの所属サブネットと経路表を読み戻します。通信は流しません。
        </p>
        {unavailable === null && (
          <p className="read-back-current">
            今の構成は<strong>構成 {currentVersion}</strong>
            {readCurrent ? "" : "（まだ調べていません）"}
          </p>
        )}
        <button
          type="button"
          className="primary"
          disabled={unavailable !== null || pending !== null || waiting}
          onClick={requestAfterApply}
        >
          {waiting ? "反映を待っています…" : pending === "readBack" ? "調べています…" : "調べる"}
        </button>
        {unavailable !== null && <p className="hint">{unavailable}</p>}
        {requestError !== null && (
          <p className="refusal" role="alert">
            <span>調べられませんでした：{requestError}</span>
          </p>
        )}
      </section>
      <section className="run-section" aria-labelledby="reachability-heading">
        <h2 id="reachability-heading">
          <RunIcon name="observe" />
          届くかを確かめる
        </h2>
        <p className="hint">
          通信は流さず、エミュレーターから読んだ経路表・パブリック
          IP・セキュリティグループの許可から、送り元から送り先のポートへ届くかどうかを判断します。
        </p>
        {configuration.connections.length === 0 && (
          <p className="hint">
            インターネットの「つなぐ」から Web の EC2 を選び、HTTPS 443 を指定してください。
          </p>
        )}
        {configuration.connections.map(({ id, from, to, port }) => (
          <button
            className="quiet"
            key={id}
            disabled={applying || pending !== null || unavailable !== null}
            onClick={() => void checkReachability(configuration, { from, to, port })}
          >
            {from.kind === "internet" ? "ユーザー" : labelIn(configuration, from.id)} →{" "}
            {labelIn(configuration, to)}:{port} を確認
          </button>
        ))}
        <p className="hint">
          Web と DB が決まると3組を自動確認します。ほかの組み合わせも個別に確認できます。
        </p>
        <ReachabilityForm
          configuration={configuration}
          unavailable={unavailable}
          pending={pending}
          applying={applying}
          onCheck={(query) => void checkReachability(configuration, query)}
        />
      </section>
      <section className="run-section" aria-labelledby="read-back-history-heading">
        <h2 id="read-back-history-heading">
          <RunIcon name="history" />
          調べた結果
        </h2>
        {records.length === 0 ? (
          <p className="hint">結果を新しい順に並べ、どの構成で調べたかを付けます。</p>
        ) : (
          <ol className="read-back-list" reversed>
            {records.toReversed().map((record) => (
              <ReadBackEntry
                key={record.order}
                record={record}
                current={record.version === currentVersion}
              />
            ))}
          </ol>
        )}
      </section>
    </section>
  );
};
