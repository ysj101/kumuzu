import { useLayoutEffect, useState } from "react";
import type { Challenge } from "../domain/challenge.ts";
import { ChallengePicker } from "./ChallengePicker.tsx";
import { AwsTerminal } from "./terminal/AwsTerminal.tsx";
import { Workbench } from "./orders/Workbench.tsx";
import { WorldBossWorkbench } from "./worldBoss/WorldBossWorkbench.tsx";

type Opened =
  { screen: "picker" } | { screen: "design"; challenge: Challenge } | { screen: "worldBoss" };

const PICKER: Opened = { screen: "picker" };

const Screen = ({ opened, onOpen }: { opened: Opened; onOpen: (opened: Opened) => void }) => {
  const leave = () => onOpen(PICKER);

  if (opened.screen === "worldBoss") {
    return <WorldBossWorkbench onLeave={leave} />;
  }
  return opened.screen === "picker" ? (
    <ChallengePicker
      onOpen={(challenge) => onOpen({ screen: "design", challenge })}
      onOpenWorldBoss={() => onOpen({ screen: "worldBoss" })}
    />
  ) : (
    <Workbench challenge={opened.challenge} onLeave={leave} />
  );
};

export const App = () => {
  const [opened, setOpened] = useState<Opened>(PICKER);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [opened]);
  const [terminalOpen, setTerminalOpen] = useState(false);

  return (
    <div className={terminalOpen ? "terminal-open" : undefined}>
      <Screen opened={opened} onOpen={setOpened} />
      <AwsTerminal open={terminalOpen} onOpenChange={setTerminalOpen} />
    </div>
  );
};
