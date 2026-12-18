import {
  COMPONENT_KIND_LABEL,
  isLocalComponentKind,
  LOCAL_COMPONENT_NOTE,
} from "../../domain/worldBoss/component.ts";
import type { ConfigurationNode } from "../../domain/worldBoss/configuration.ts";
import type { ConfigurationProblem } from "../../domain/worldBoss/configurationResolution.ts";
import { WORLD_BOSS_TABLE_NAME } from "../../domain/worldBoss/storageBinding.ts";
import { NODE_WIDTH } from "../design/geometry.ts";
import { NameField } from "../design/NameField.tsx";
import type { ConnectingRole } from "../design/connectingRole.ts";
import { useCardDrag } from "../design/useCardDrag.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";

const CARD_GLYPH_SIZE_PX = 28;

type ComponentCardProps = {
  node: ConfigurationNode;
  problems: ConfigurationProblem[];
  connectingRole: ConnectingRole;
  onRename: (label: string) => void;
  onMove: (position: ConfigurationNode["position"]) => void;
  onRemove: () => void;
  onStartConnecting: () => void;
  onConnectHere: () => void;
};

const ComponentIdentity = ({ node, onRename }: Pick<ComponentCardProps, "node" | "onRename">) => {
  if (isLocalComponentKind(node.kind)) {
    return <p className="local-note">{LOCAL_COMPONENT_NOTE}</p>;
  }
  return (
    <>
      <NameField key={node.label} label={node.label} onRename={onRename} />
      {node.kind === "dynamoDbTable" && (
        <p className="storage-note">
          実行時の保存先：教材の固定のテーブル <code>{WORLD_BOSS_TABLE_NAME}</code>
          （項目は実行ID で分かれます）
        </p>
      )}
    </>
  );
};

export const ComponentCard = (props: ComponentCardProps) => {
  const { node, problems, connectingRole } = props;
  const dragHandlers = useCardDrag(node.position, props.onMove);
  const local = isLocalComponentKind(node.kind);

  return (
    <article
      className="node-card component-card"
      data-origin={local ? "local" : "aws"}
      data-state={problems.length > 0 ? "failed" : "available"}
      data-connecting={connectingRole}
      data-node-id={node.id}
      aria-label={local ? node.label : `${COMPONENT_KIND_LABEL[node.kind]} ${node.label}`}
      style={{ left: node.position.x, top: node.position.y, width: NODE_WIDTH }}
    >
      <div className="node-handle" {...dragHandlers}>
        <ComponentGlyph kind={node.kind} sizePx={CARD_GLYPH_SIZE_PX} />
        <span className={local ? "local-title" : undefined}>{COMPONENT_KIND_LABEL[node.kind]}</span>
      </div>
      <ComponentIdentity node={node} onRename={props.onRename} />
      {problems.length > 0 && (
        <ul className="component-problems">
          {problems.map((problem) => (
            <li key={problem.message} data-problem-kind={problem.kind}>
              {problem.message}
            </li>
          ))}
        </ul>
      )}
      <div className="node-actions">
        {connectingRole === "candidate" ? (
          <button type="button" className="primary" onClick={props.onConnectHere}>
            ここへつなぐ
          </button>
        ) : (
          <button
            type="button"
            className="quiet"
            disabled={connectingRole === "source"}
            onClick={props.onStartConnecting}
          >
            つなぐ
          </button>
        )}
        {!local && (
          <button type="button" className="quiet" onClick={props.onRemove}>
            図から外す
          </button>
        )}
      </div>
    </article>
  );
};
