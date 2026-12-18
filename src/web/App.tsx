import { useLayoutEffect, useState } from "react";
import { pathOf, screenAt, type Screen as Opened } from "./challengePaths.ts";
import { ChallengePicker } from "./ChallengePicker.tsx";
import { AwsTerminal } from "./terminal/AwsTerminal.tsx";
import { Workbench } from "./orders/Workbench.tsx";
import { PrivateDatabaseWorkbench } from "./privateDatabase/PrivateDatabaseWorkbench.tsx";
import { WorldBossWorkbench } from "./worldBoss/WorldBossWorkbench.tsx";

const base = import.meta.env.BASE_URL;
const currentScreen = () => screenAt(window.location.pathname, base, window.history.state);
const PICKER: Opened = { screen: "picker" };

const Screen = ({ opened, onOpen }: { opened: Opened; onOpen: (opened: Opened) => void }) => {
  const leave = () => onOpen(PICKER);

  if (opened.screen === "worldBoss") {
    return (
      <WorldBossWorkbench
        onLeave={leave}
        advanced={opened.advanced}
        onExplore={() => onOpen({ screen: "worldBoss", advanced: true })}
      />
    );
  }
  if (opened.screen === "privateDatabase") {
    return <PrivateDatabaseWorkbench onLeave={leave} />;
  }
  return opened.screen === "picker" ? (
    <ChallengePicker
      onOpen={(challenge) => onOpen({ screen: "design", challenge, followUp: false })}
      onOpenWorldBoss={() => onOpen({ screen: "worldBoss", advanced: false })}
    />
  ) : (
    <Workbench
      challenge={opened.challenge}
      onLeave={leave}
      followUp={opened.followUp}
      onChangeStep={(followUp) => onOpen({ ...opened, followUp })}
    />
  );
};

export const App = () => {
  const [opened, setOpened] = useState<Opened>(currentScreen);
  function navigate(next: Opened) {
    // 自分で入力した要件は履歴の各エントリだけに持たせ、URLには載せない。
    const state = next.screen === "design" && !next.challenge.slug ? next.challenge.goal : null;
    window.history.pushState(state, "", base + pathOf(next) + window.location.search);
    setOpened(next);
  }
  useLayoutEffect(() => {
    const restore = () => setOpened(currentScreen());
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useLayoutEffect(() => {
    if (opened.screen === "picker" && window.location.pathname !== base) {
      window.history.replaceState(null, "", base + window.location.search);
    }
    window.scrollTo(0, 0);
  }, [opened]);
  const [terminalOpen, setTerminalOpen] = useState(false);

  return (
    <div className={terminalOpen ? "terminal-open" : undefined}>
      <Screen opened={opened} onOpen={navigate} />
      <AwsTerminal open={terminalOpen} onOpenChange={setTerminalOpen} />
    </div>
  );
};
