import { useState } from "react";
import type { Challenge } from "../domain/challenge.ts";
import { ChallengePicker } from "./ChallengePicker.tsx";
import { Workbench } from "./Workbench.tsx";

export const App = () => {
  const [challenge, setChallenge] = useState<Challenge | null>(null);

  return challenge === null ? (
    <ChallengePicker onOpen={setChallenge} />
  ) : (
    <Workbench challenge={challenge} onLeave={() => setChallenge(null)} />
  );
};
