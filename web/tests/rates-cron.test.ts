import { Cron } from "croner";
import { describe, expect, it, vi } from "vitest";
import { nextRunAfter, nextRuns, runsPerMonth, validateCron } from "@/lib/rates/cron";
import { RATE_SOURCE_IDS, RATE_SOURCES } from "@/lib/rates/sources";

describe("rates cron", () => {
  it.each([["1-59/5 * * * *", 8928], ["2-59/15 * * * *", 2976], ["5 * * * *", 744], ["10 */2 * * *", 372], ["20 * * * *", 744]])(
    "%s runs %i times in 31 days", (mask, n) => expect(runsPerMonth(mask)).toBe(n));

  it("accepts every default mask", () => {
    for (const id of RATE_SOURCE_IDS) expect(validateCron(RATE_SOURCES[id].defaultCron)).toBeNull();
  });

  it("refuses 6 fields, nicknames and garbage", () => {
    for (const m of ["0 * * * * *", "@hourly", "x", "61 * * * *", "* * * *", ""]) expect(validateCron(m), m).not.toBeNull();
  });

  it("evaluates in Israeli time across the October change", () => {
    // 2026-10-25 02:00 IDT → 01:00 IST: 03:00 that day is UTC+2.
    expect(nextRunAfter("0 3 * * *", new Date("2026-10-24T12:00:00Z"))?.toISOString()).toBe("2026-10-25T01:00:00.000Z");
    expect(nextRunAfter("0 3 * * *", new Date("2026-10-23T12:00:00Z"))?.toISOString()).toBe("2026-10-24T00:00:00.000Z");
  });

  it("returns a run strictly after the given instant", () => {
    expect(nextRunAfter("5 * * * *", new Date("2026-12-11T17:05:00Z"))?.toISOString()).toBe("2026-12-11T18:05:00.000Z");
  });

  it("lists the next runs in order", () => {
    expect(nextRuns("1-59/5 * * * *", new Date("2026-12-11T17:00:00Z"), 3).map((d) => d.toISOString()))
      .toEqual(["2026-12-11T17:01:00.000Z", "2026-12-11T17:06:00.000Z", "2026-12-11T17:11:00.000Z"]);
  });
});

describe("runsPerMonth on day-restricted masks", () => {
  it.each([["* * * * *", 44640], ["0 9 * * 1-5", 21], ["30 6 1,15 * *", 2], ["0 0 31 2 *", 0]])(
    "%s runs %i times in 31 days", (mask, n) => expect(runsPerMonth(mask)).toBe(n));
  // Counts croner steps, not milliseconds: a shared CI runner's clock made a timing bound flaky.
  // Walking every run of "* * * * *" would take 44,640 steps; one day plus a probe per day stays near 1,500.
  it("takes about a day's worth of steps on the busiest mask, not a month's", () => {
    const steps = vi.spyOn(Cron.prototype, "nextRun");
    try {
      expect(runsPerMonth("* * * * *")).toBe(44640);
      expect(steps.mock.calls.length).toBeLessThan(2000);
    } finally {
      steps.mockRestore();
    }
  });
});
