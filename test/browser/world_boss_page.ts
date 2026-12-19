import assert from "node:assert/strict";
import type { Locator, Page } from "playwright";
import type {
  ExperimentScenario,
  ExpectedOutcome,
  ReferenceConfiguration,
} from "../../src/domain/worldBoss/experimentExpectation.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "../../src/domain/worldBoss/player.ts";

const SETTLE_MS = 300;
const ACTION_TIMEOUT_MS = 60_000;

// 画面から読める、確定状態と端末の表示。フィクスチャの期待もこの形にして比べる
export type ShownOutcome = {
  confirmedHp: number;
  stateVersion: number;
  winner: PlayerId | "none";
  terminals: Partial<Record<PlayerId, { displayedHp: number; lastReceivedVersion: number }>>;
};

export const expectedShownOutcome = (outcome: ExpectedOutcome): ShownOutcome => ({
  confirmedHp: outcome.confirmed.boss.confirmedHp,
  stateVersion: outcome.confirmed.boss.stateVersion,
  winner: outcome.confirmed.boss.lastHit?.winnerPlayerId ?? "none",
  terminals: Object.fromEntries(
    outcome.terminalDisplays.map(({ playerId, displayedHp, lastReceivedVersion }) => [
      playerId,
      { displayedHp, lastReceivedVersion },
    ]),
  ),
});

// その参照構成での、勝者が一つに決まる期待
export const fixedOutcomeOf = (
  scenario: ExperimentScenario,
  configuration: ReferenceConfiguration,
): ShownOutcome => {
  const expectation = scenario.expectations.find(
    (each) => each.configuration === configuration && each.kind === "fixedOutcome",
  );
  assert.ok(
    expectation?.kind === "fixedOutcome",
    `${scenario.id} に ${configuration} の期待がない`,
  );
  return expectedShownOutcome(expectation.outcome);
};

export const worldBossPage = (page: Page) => {
  const button = (name: string | RegExp): Locator =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (playerId: PlayerId): Locator =>
    page.getByRole("article", { name: `${PLAYER_LABEL[playerId]}の端末の操作と表示` });
  const numberIn = async (locator: Locator, attribute: string): Promise<number> =>
    Number(await locator.first().getAttribute(attribute));

  const readSequence = async (): Promise<string | null> =>
    (await page.locator("[data-read-sequence]").count()) === 0
      ? null
      : page.locator("[data-read-sequence]").first().getAttribute("data-read-sequence");

  // DB を読み出し、新しい読出しが画面に出るまで待つ
  const readDatabase = async (): Promise<void> => {
    const before = await readSequence();
    await button(/を読み出す/).click();
    await page.waitForFunction(
      (previous) =>
        document.querySelector("[data-read-sequence]")?.getAttribute("data-read-sequence") !==
        previous,
      before,
    );
  };

  // 端末の数値は、表示に出ている端末だけを読む（期待に書かれていない端末は比べない）
  const shownOutcome = async (players: PlayerId[]): Promise<ShownOutcome> => {
    await readDatabase();
    const terminals = Object.fromEntries(
      await Promise.all(
        players.map(async (playerId) => [
          playerId,
          {
            displayedHp: await numberIn(
              terminal(playerId).locator("[data-displayed-hp]"),
              "data-displayed-hp",
            ),
            lastReceivedVersion: await numberIn(
              terminal(playerId).locator("[data-last-received-version]"),
              "data-last-received-version",
            ),
          },
        ]),
      ),
    );
    const winner = await page.locator("[data-winner]").first().getAttribute("data-winner");
    const parsedWinner = playerIdSchema.safeParse(winner);
    return {
      confirmedHp: await numberIn(page.locator("[data-confirmed-hp]"), "data-confirmed-hp"),
      stateVersion: await numberIn(page.locator("[data-state-version]"), "data-state-version"),
      winner: parsedWinner.success ? parsedWinner.data : "none",
      terminals,
    };
  };

  const press = async (playerId: PlayerId): Promise<void> => {
    await terminal(playerId).getByRole("button", { name: "攻撃する" }).click();
    await page.waitForTimeout(SETTLE_MS);
  };

  const settle = () => page.waitForTimeout(SETTLE_MS);

  const historyText = async (): Promise<string> => {
    await page.getByText("攻撃順・観測履歴", { exact: true }).click();
    return (await page.getByRole("region", { name: /履歴（観測番号の順）/ }).innerText()).replace(
      /\s+/g,
      " ",
    );
  };
  const startExperiment = async (experimentId: string): Promise<void> => {
    await page.getByRole("combobox", { name: "実験メニュー" }).selectOption(experimentId);
    await page.locator(`button[data-experiment-id=${experimentId}]`).click();
    await page.locator("#active-run-heading").waitFor({ timeout: ACTION_TIMEOUT_MS });
  };

  return {
    button,
    terminal,
    press,
    settle,
    readDatabase,
    shownOutcome,
    historyText,
    startExperiment,
  };
};

export const playersIn = (expected: ShownOutcome): PlayerId[] =>
  playerIdSchema.options.filter((playerId) => expected.terminals[playerId] !== undefined);
