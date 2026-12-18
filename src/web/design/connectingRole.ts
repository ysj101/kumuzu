export type ConnectingRole = "idle" | "source" | "candidate";

export const connectingRoleOf = (sourceNodeId: string | null, nodeId: string): ConnectingRole => {
  if (sourceNodeId === null) {
    return "idle";
  }
  return sourceNodeId === nodeId ? "source" : "candidate";
};
