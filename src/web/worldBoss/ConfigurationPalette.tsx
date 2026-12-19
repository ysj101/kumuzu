import { isPlayer } from "./designDraft.ts";
import { LOCAL_COMPONENT_ID } from "../../domain/worldBoss/configurationEditing.ts";
import { PaletteItem } from "../design/PaletteItem.tsx";
import type { Point } from "../design/geometry.ts";
import {
  componentKindSchema,
  isLocalComponentKind,
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  type ComponentKind,
} from "../../domain/worldBoss/component.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { referenceConfigurationSchema } from "../../domain/worldBoss/experimentExpectation.ts";
import {
  REFERENCE_CONFIGURATION_LABEL,
  REFERENCE_CONFIGURATIONS,
} from "../../domain/worldBoss/referenceConfigurations.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";
import type { Connecting } from "./useConnecting.ts";

const PALETTE_GLYPH_SIZE_PX = 28;

type ConfigurationPaletteProps = {
  connecting: Connecting;
  configuration: WorldBossConfiguration;
  onAdd: (kind: ComponentKind, position?: Point) => void;
  onLoad: (configuration: WorldBossConfiguration) => void;
};

const LOADABLE_REFERENCES = referenceConfigurationSchema.options.flatMap((name) => {
  const configuration = REFERENCE_CONFIGURATIONS[name];
  return configuration === undefined ? [] : [{ name, configuration }];
});

const ConnectingHint = ({ connecting }: { connecting: Connecting }) => {
  if (connecting.choice !== null) {
    return (
      <p className="connecting-hint" role="status">
        操作を選択
        {connecting.choice.operations.map((operation) => (
          <button
            key={operation}
            type="button"
            className="quiet"
            onClick={() => connecting.choose(operation)}
          >
            {CONNECTION_OPERATION_LABEL[operation]}
          </button>
        ))}
        <button type="button" className="quiet" onClick={connecting.cancel}>
          やめる
        </button>
      </p>
    );
  }
  if (connecting.sourceNodeId === null) {
    return null;
  }
  return (
    <p className="connecting-hint" role="status">
      接続先を選択
      <button type="button" className="quiet" onClick={connecting.cancel}>
        やめる
      </button>
    </p>
  );
};

export const ConfigurationPalette = (props: ConfigurationPaletteProps) => (
  <div className="palette">
    {componentKindSchema.options
      .filter((kind) => !isPlayer(kind))
      .map((kind) => (
        <PaletteItem
          key={kind}
          id={isLocalComponentKind(kind) ? `boss-part-${LOCAL_COMPONENT_ID[kind]}` : undefined}
          disabled={
            isLocalComponentKind(kind) &&
            props.configuration.nodes.some((node) => node.kind === kind)
          }
          onAdd={(position) => props.onAdd(kind, position)}
        >
          <ComponentGlyph kind={kind} sizePx={PALETTE_GLYPH_SIZE_PX} />
          {COMPONENT_KIND_LABEL[kind]}
        </PaletteItem>
      ))}
    <details className="boss-examples">
      <summary>構成例を読み込む</summary>
      <p>今の図を置き換えます。</p>
      {LOADABLE_REFERENCES.map(({ name, configuration }) => (
        <button
          key={name}
          type="button"
          className="quiet"
          onClick={(event) => {
            event.currentTarget.closest("details")?.removeAttribute("open");
            props.onLoad(configuration);
          }}
        >
          {REFERENCE_CONFIGURATION_LABEL[name]}を読み込む
        </button>
      ))}
    </details>
    <ConnectingHint connecting={props.connecting} />
  </div>
);
