import type { AttackId } from "../../domain/worldBoss/attack.ts";
import type { ObservationEvent } from "../../domain/worldBoss/observationEvent.ts";
import {
  attackOrderLinesOf,
  historyRowsOf,
  type AttackOrderLine,
  type HistoryRow,
} from "../../domain/worldBoss/observationHistory.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";

type Labels = ReadonlyMap<AttackId, string>;

const OrderRow = ({ line, labels }: { line: AttackOrderLine; labels: Labels }) => (
  <tr data-order-point={line.point}>
    <th scope="row">{line.label}</th>
    <td>
      {line.entries.length === 0 ? (
        <span className="hint">まだありません</span>
      ) : (
        <ol className="order-entries">
          {line.entries.map((entry) => (
            <li key={entry.attackId} data-player-id={entry.playerId}>
              {labels.get(entry.attackId) ?? entry.attackId}
              <span className="hint">（観測 {entry.sequence}）</span>
            </li>
          ))}
        </ol>
      )}
    </td>
    <td className="order-headline">{line.headline}</td>
  </tr>
);

const subjectOf = (row: HistoryRow, labels: Labels): string => {
  if (row.attackId !== null) {
    return labels.get(row.attackId) ?? row.attackId;
  }
  return row.playerId === null ? "実行の全体" : `${PLAYER_LABEL[row.playerId]}の端末`;
};

const HistoryLine = ({ row, labels }: { row: HistoryRow; labels: Labels }) => (
  <li data-point={row.point} data-status={row.status} data-source={row.source}>
    <span className="history-sequence">{row.sequence}</span>
    <span className="history-provenance">{row.provenance}</span>
    <span className="history-subject">{subjectOf(row, labels)}</span>
    <span className="history-detail">{row.detail}</span>
  </li>
);

type ObservationHistoryProps = { observations: ObservationEvent[]; labels: Labels };

export const AttackOrders = ({ observations, labels }: ObservationHistoryProps) => (
  <section className="run-section" aria-labelledby="orders-heading">
    <h2 id="orders-heading">押した順・受付に届いた順・確定した順</h2>
    <table className="orders">
      <tbody>
        {attackOrderLinesOf(observations).map((line) => (
          <OrderRow key={line.point} line={line} labels={labels} />
        ))}
      </tbody>
    </table>
  </section>
);

export const ObservationHistory = ({ observations, labels }: ObservationHistoryProps) => (
  <section className="run-section" aria-labelledby="history-heading">
    <h2 id="history-heading">履歴（観測番号の順）</h2>
    {observations.length === 0 ? (
      <p className="hint">まだ観測がありません。</p>
    ) : (
      <ol className="history">
        {historyRowsOf(observations).map((row) => (
          <HistoryLine key={row.sequence} row={row} labels={labels} />
        ))}
      </ol>
    )}
  </section>
);
