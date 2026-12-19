import type {
  Connection,
  ConnectionSource,
  PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import { ArrowStroke } from "../design/ConnectionArrow.tsx";
import { centerOf, edgePointOf, midpointOf, type Point } from "../design/geometry.ts";
import type { Bounds } from "../design/innermostFrame.ts";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { arrowBoxOf } from "./areaLayout.ts";
import { sourceNodeIdOf } from "./configurationEditing.ts";
import { PALETTE_KIND_LABEL } from "./placement.ts";

type Configuration = PrivateDatabaseConfiguration;
type Ends = { from: Point; to: Point };

// 動かしている間も付いていくよう、箱は離す前のずれを足した位置で受け取る
export type ArrowBoxOf = (nodeId: string) => Bounds | undefined;

export const arrowBoxesOf =
  (configuration: Configuration, offsetOf: (nodeId: string) => Point): ArrowBoxOf =>
  (nodeId) => {
    const box = arrowBoxOf(configuration, nodeId);
    if (box === undefined) return undefined;
    const offset = offsetOf(nodeId);
    return { ...box, x: box.x + offset.x, y: box.y + offset.y };
  };

const endsOf = (boxOf: ArrowBoxOf, connection: Connection): Ends | undefined => {
  const from = boxOf(sourceNodeIdOf(connection.from));
  const to = boxOf(connection.to);
  return from === undefined || to === undefined
    ? undefined
    : { from: edgePointOf(from, centerOf(to)), to: edgePointOf(to, centerOf(from)) };
};

type ArrowProps = { boxOf: ArrowBoxOf; connection: Connection };

export const ConnectionStroke = ({ boxOf, connection }: ArrowProps) => {
  const ends = endsOf(boxOf, connection);
  return ends === undefined ? null : <ArrowStroke from={ends.from} to={ends.to} />;
};

const sourceLabelOf = (configuration: Configuration, source: ConnectionSource): string =>
  source.kind === "internet"
    ? PALETTE_KIND_LABEL.internet
    : (configuration.elements.find(({ id }) => id === source.id)?.label ?? "");

type ArrowLabelProps = ArrowProps & { configuration: Configuration; onRemove: () => void };

export const ConnectionLabel = ({
  boxOf,
  connection,
  configuration,
  onRemove,
}: ArrowLabelProps) => {
  const ends = endsOf(boxOf, connection);
  if (ends === undefined) {
    return null;
  }
  const middle = midpointOf(ends.from, ends.to);
  const from = sourceLabelOf(configuration, connection.from);
  const to = configuration.elements.find(({ id }) => id === connection.to)?.label ?? "";
  const label = `${from} から ${to} への矢印`;
  return (
    <div
      className="connection-label arrow-label"
      role="group"
      aria-label={label}
      style={{ left: middle.x, top: middle.y }}
    >
      <span className="arrow-port">TCP {connection.port}</span>
      <RemoveButton label={`${label}（TCP ${connection.port}）`} onRemove={onRemove} />
    </div>
  );
};
