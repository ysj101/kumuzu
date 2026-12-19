import { useState } from "react";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import type { ReachabilityQuery } from "../../domain/privateDatabase/reachability.ts";
import {
  destinationChoicesOf,
  INITIAL_CHOICE,
  portChoicesOf,
  reachabilityQueryOf,
  resolvedChoiceOf,
  sourceChoicesOf,
  type SideChoice,
} from "./reachabilityQuery.ts";
import type { PendingRequest } from "./useReadBackHistory.ts";
import { useRequestAfterApply } from "./useRequestAfterApply.ts";

const SideSelect = ({
  label,
  choices,
  chosen,
  onChoose,
}: {
  label: string;
  choices: SideChoice[];
  chosen: string;
  onChoose: (nodeId: string) => void;
}) => (
  <label>
    {label}
    <select value={chosen} onChange={(event) => onChoose(event.target.value)}>
      {choices.map(({ nodeId, label: choiceLabel }) => (
        <option key={nodeId} value={nodeId}>
          {choiceLabel}
        </option>
      ))}
    </select>
  </label>
);

type ReachabilityFormProps = {
  configuration: PrivateDatabaseConfiguration;
  unavailable: string | null;
  pending: PendingRequest | null;
  applying: boolean;
  onCheck: (query: ReachabilityQuery) => void;
};

export const ReachabilityForm = ({
  configuration,
  unavailable,
  pending,
  applying,
  onCheck,
}: ReachabilityFormProps) => {
  const [chosen, setChosen] = useState(INITIAL_CHOICE);
  const choice = resolvedChoiceOf(configuration, chosen);
  const { waiting, requestAfterApply } = useRequestAfterApply(applying, () => {
    if (choice !== null && unavailable === null) onCheck(reachabilityQueryOf(choice));
  });
  if (choice === null) {
    return <p className="hint">EC2 インスタンスを置くと確かめられます</p>;
  }
  return (
    <form
      className="reachability-form"
      aria-label="届くかを確かめる"
      onSubmit={(event) => {
        event.preventDefault();
        requestAfterApply();
      }}
    >
      <div className="reachability-choices">
        <SideSelect
          label="送り元"
          choices={sourceChoicesOf(configuration)}
          chosen={choice.fromNodeId}
          onChoose={(fromNodeId) => setChosen({ ...choice, fromNodeId })}
        />
        <SideSelect
          label="送り先"
          choices={destinationChoicesOf(configuration)}
          chosen={choice.to}
          onChoose={(to) => setChosen({ ...choice, to })}
        />
        <label>
          ポート
          <select
            value={choice.port}
            onChange={(event) => setChosen({ ...choice, port: Number(event.target.value) })}
          >
            {portChoicesOf(configuration).map(({ port, label }) => (
              <option key={port} value={port}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="submit"
        className="primary"
        disabled={unavailable !== null || pending !== null || waiting}
      >
        {waiting
          ? "反映を待っています…"
          : pending === "reachability"
            ? "確かめています…"
            : "確かめる"}
      </button>
    </form>
  );
};
