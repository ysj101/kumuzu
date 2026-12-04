export const formatTime = (isoDateTime: string): string =>
  new Date(isoDateTime).toLocaleTimeString("ja-JP", { hour12: false });
