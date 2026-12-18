import { PaletteItem } from "../design/PaletteItem.tsx";
import type { Point } from "../design/geometry.ts";
import {
  awsResourceKindSchema,
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  type AwsResourceKind,
} from "../../domain/worldBoss/component.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { referenceConfigurationSchema } from "../../domain/worldBoss/experimentExpectation.ts";
import {
  REFERENCE_CONFIGURATION_LABEL,
  REFERENCE_CONFIGURATIONS,
} from "../../domain/worldBoss/referenceConfigurations.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";
import type { Connecting } from "./useConnecting.ts";

const PALETTE_GLYPH_SIZE_PX = 48;

type ConfigurationPaletteProps = {
  connecting: Connecting;
  onAddResource: (kind: AwsResourceKind, position?: Point) => void;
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
        引く操作を選んでください。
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
      操作を受ける側の「ここへつなぐ」を押してください。
      <button type="button" className="quiet" onClick={connecting.cancel}>
        やめる
      </button>
    </p>
  );
};

export const ConfigurationPalette = (props: ConfigurationPaletteProps) => (
  <div className="palette">
    {awsResourceKindSchema.options.map((kind) => (
      <PaletteItem key={kind} onAdd={(position) => props.onAddResource(kind, position)}>
        <ComponentGlyph kind={kind} sizePx={PALETTE_GLYPH_SIZE_PX} />
        {COMPONENT_KIND_LABEL[kind]}
      </PaletteItem>
    ))}
    {LOADABLE_REFERENCES.map(({ name, configuration }) => (
      <button
        key={name}
        type="button"
        className="quiet"
        onClick={() => props.onLoad(configuration)}
      >
        {REFERENCE_CONFIGURATION_LABEL[name]}を読み込む
      </button>
    ))}
    <ConnectingHint connecting={props.connecting} />
  </div>
);
