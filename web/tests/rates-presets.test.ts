import { describe, expect, it } from "vitest";
import { parseSchedule, scheduleMask, type Schedule } from "@/lib/rates/presets";
import { validateCron } from "@/lib/rates/cron";
import { RATE_SOURCE_IDS, RATE_SOURCES } from "@/lib/rates/sources";

describe("schedule presets", () => {
  it.each<[string, Schedule]>([
    ["1-59/5 * * * *", { kind: "minutes", every: 5, from: 1 }],
    ["2-59/15 * * * *", { kind: "minutes", every: 15, from: 2 }],
    ["*/10 * * * *", { kind: "minutes", every: 10, from: 0 }],
    ["20 * * * *", { kind: "hourly", minute: 20 }],
    ["10 */2 * * *", { kind: "hours", every: 2, minute: 10 }],
    ["30 19 * * *", { kind: "daily", hour: 19, minute: 30 }],
  ])("reads %s as a preset", (mask, schedule) => {
    expect(parseSchedule(mask)).toEqual(schedule);
  });

  it.each(["0 9 * * 1-5", "*/7 * * * *", "0 0 1 * *", "15,45 * * * *", "1-30/5 * * * *", "0 */5 * * *", "garbage"])("keeps %s as a custom mask", (mask) => {
    expect(parseSchedule(mask)).toEqual({ kind: "custom", mask });
  });

  it("reads every default mask as a preset", () => {
    for (const id of RATE_SOURCE_IDS) expect(parseSchedule(RATE_SOURCES[id].defaultCron).kind).not.toBe("custom");
  });

  it.each<[Schedule, string]>([
    [{ kind: "minutes", every: 5, from: 1 }, "1-59/5 * * * *"],
    [{ kind: "minutes", every: 15, from: 0 }, "*/15 * * * *"],
    [{ kind: "hourly", minute: 5 }, "5 * * * *"],
    [{ kind: "hours", every: 6, minute: 0 }, "0 */6 * * *"],
    [{ kind: "daily", hour: 3, minute: 30 }, "30 3 * * *"],
    [{ kind: "custom", mask: "0 9 * * 1-5" }, "0 9 * * 1-5"],
  ])("writes %j as %s", (schedule, mask) => {
    expect(scheduleMask(schedule)).toBe(mask);
    expect(validateCron(mask)).toBeNull();
  });

  it("round-trips every preset it writes", () => {
    const all: Schedule[] = [
      ...[5, 10, 15, 20, 30].flatMap((every) => [0, every - 1].map((from) => ({ kind: "minutes" as const, every, from }))),
      { kind: "hourly", minute: 59 },
      ...[2, 3, 4, 6, 12].map((every) => ({ kind: "hours" as const, every, minute: 7 })),
      { kind: "daily", hour: 23, minute: 0 },
    ];
    for (const s of all) expect(parseSchedule(scheduleMask(s))).toEqual(s);
  });
});
