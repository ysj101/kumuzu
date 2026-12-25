import { OrderGuide } from "./orders/OrderGuide.tsx";
import { ReservationWorkbench } from "./reservation/ReservationWorkbench.tsx";
import { useLayoutEffect, useRef, useState } from "react";
import { pathOf, screenAt, type Screen as Opened } from "./challengePaths.ts";
import { ChallengePicker } from "./ChallengePicker.tsx";
import { AwsTerminal } from "./terminal/AwsTerminal.tsx";
import { ordersChallenge } from "../domain/catalog.ts";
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
        onExample={() => onOpen({ screen: "worldBoss", advanced: false })}
        onExplore={() => onOpen({ screen: "worldBoss", advanced: true })}
      />
    );
  }
  if (opened.screen === "reservation") return <ReservationWorkbench onLeave={leave} />;
  if (opened.screen === "privateDatabase") {
    return <PrivateDatabaseWorkbench onLeave={leave} />;
  }
  if (opened.screen === "ordersGuide")
    return (
      <OrderGuide
        onLeave={leave}
        onNext={(orderId) => onOpen({ screen: "ordersLesson", followUp: false, orderId })}
      />
    );
  if (opened.screen === "ordersLesson")
    return (
      <Workbench
        challenge={
          opened.orderId
            ? { ...ordersChallenge, sampleInput: JSON.stringify({ orderId: opened.orderId }) }
            : ordersChallenge
        }
        guided
        onLeave={leave}
        followUp={opened.followUp}
        onChangeStep={(followUp) => onOpen({ ...opened, followUp })}
      />
    );
  return opened.screen === "picker" || opened.screen === "catalog" ? (
    <ChallengePicker
      fullScreen={opened.screen === "catalog"}
      onShowCatalog={() => onOpen({ screen: "catalog" })}
      onHome={leave}
      onOpen={(challenge) => onOpen({ screen: "design", challenge, followUp: false })}
      onStartGuide={() => onOpen({ screen: "ordersGuide" })}
      onOpenWorldBoss={() => onOpen({ screen: "worldBoss", advanced: true })}
      onOpenReservation={() => onOpen({ screen: "reservation" })}
      onOpenPrivateDatabase={() => onOpen({ screen: "privateDatabase" })}
    />
  ) : (
    <Workbench
      challenge={opened.challenge}
      guided={false}
      onLeave={leave}
      followUp={opened.screen === "design" && opened.followUp}
      onChangeStep={(followUp) =>
        onOpen({
          screen: "design",
          challenge: opened.challenge,
          followUp,
        })
      }
    />
  );
};

export const App = () => {
  const content = useRef<HTMLDivElement>(null);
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
    content.current?.scrollTo(0, 0);
  }, [opened]);
  const [terminalOpen, setTerminalOpen] = useState(false);

  return (
    <div className="app-layout">
      <div ref={content} className="app-content">
        <Screen opened={opened} onOpen={navigate} />
      </div>
      <AwsTerminal open={terminalOpen} onOpenChange={setTerminalOpen} />
    </div>
  );
};
