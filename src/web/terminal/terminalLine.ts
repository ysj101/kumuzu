import type { ActivityTone, AwsActivityEntry } from "../../browserAws/awsActivity.ts";

const CLOCK_DIGITS = 2;
const MILLISECOND_DIGITS = 3;

export type TerminalLine = { time: string; tag: string; text: string; tone: ActivityTone };

const padded = (value: number, digits: number): string => String(value).padStart(digits, "0");

// 起動の段階は数百ミリ秒で進むので、ミリ秒まで出す
export const formatClockWithMilliseconds = (at: number): string => {
  const date = new Date(at);
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => padded(value, CLOCK_DIGITS))
    .join(":");
  return `${clock}.${padded(date.getMilliseconds(), MILLISECOND_DIGITS)}`;
};

export const terminalLineOf = (entry: AwsActivityEntry): TerminalLine => ({
  time: formatClockWithMilliseconds(entry.at),
  tag: "moto",
  text: entry.text,
  tone: entry.tone,
});
