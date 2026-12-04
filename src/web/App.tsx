import { useState } from "react";
import type { Challenge } from "../domain/challenge.ts";
import { ChallengePicker } from "./ChallengePicker.tsx";
import { Workbench } from "./Workbench.tsx";
import { WorldBossWorkbench } from "./worldBoss/WorldBossWorkbench.tsx";

type Opened =
  { screen: "picker" } | { screen: "design"; challenge: Challenge } | { screen: "worldBoss" };

const PICKER: Opened = { screen: "picker" };

export const App = () => {
  const [opened, setOpened] = useState<Opened>(PICKER);
  const leave = () => setOpened(PICKER);

  if (opened.screen === "worldBoss") {
    return <WorldBossWorkbench onLeave={leave} />;
  }
  return opened.screen === "picker" ? (
    <ChallengePicker
      onOpen={(challenge) => setOpened({ screen: "design", challenge })}
      onOpenWorldBoss={() => setOpened({ screen: "worldBoss" })}
    />
  ) : (
    <Workbench challenge={opened.challenge} onLeave={leave} />
  );
};
