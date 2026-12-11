import { describe, expect, it, vi } from "vitest";
import { getConfig } from "@/lib/config";
import { scheduleRateSources } from "@/lib/rates/schedule";
import type { RateSourceId } from "@/lib/rates/sources";

type Timer = { id: number; fn: () => void; at: number; cleared: boolean };

function harness(start: string) {
  let clock = new Date(start).getTime();
  const timers: Timer[] = [];
  const log = { info: vi.fn(), error: vi.fn() };
  return {
    timers, log,
    now: () => new Date(clock),
    setTimer: (fn: () => void, ms: number) => { const t = { id: timers.length + 1, fn, at: clock + ms, cleared: false }; timers.push(t); return t.id; },
    clearTimer: (id: unknown) => { const t = timers.find((x) => x.id === id); if (t) t.cleared = true; },
    live: () => timers.filter((t) => !t.cleared && !(t as Timer & { fired?: boolean }).fired),
    /** Moves the clock to the earliest live timer (minus `early` ms) and fires it. */
    fireNext(early = 0) {
      const t = timers.filter((x) => !x.cleared && !(x as Timer & { fired?: boolean }).fired).sort((a, b) => a.at - b.at)[0];
      (t as Timer & { fired?: boolean }).fired = true;
      clock = t.at - early;
      t.fn();
      return t;
    },
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

describe("scheduleRateSources", () => {
  // 2026-12-11 17:00:30 UTC = 19:00:30 in Jerusalem (winter, UTC+2).
  const START = "2026-12-11T17:00:30Z";

  function setup(settings: Partial<Record<RateSourceId, { enabled: boolean; cron: string }>>, run: (id: RateSourceId) => boolean = () => true) {
    const h = harness(START);
    const ids = Object.keys(settings) as RateSourceId[];
    const store = { ...settings };
    const runSpy = vi.fn(run);
    const s = scheduleRateSources({ ids, settings: (id) => store[id]!, run: runSpy, now: h.now, setTimer: h.setTimer, clearTimer: h.clearTimer, log: h.log });
    return { h, s, store, run: runSpy };
  }

  it("arms each enabled source at its next run", () => {
    const { h } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" }, oxr: { enabled: true, cron: "5 * * * *" } });
    expect(h.live().map((t) => iso(t.at)).sort()).toEqual(["2026-12-11T17:01:00.000Z", "2026-12-11T17:05:00.000Z"]);
  });

  it("runs a source when its timer fires, then re-arms it", () => {
    const { h, run } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } });
    h.fireNext();
    expect(run).toHaveBeenCalledWith("fixer");
    expect(h.live().map((t) => iso(t.at))).toEqual(["2026-12-11T17:06:00.000Z"]);
  });

  it("a timer firing a moment early never runs twice", () => {
    const { h, run } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } });
    h.fireNext(5);
    expect(run).toHaveBeenCalledTimes(1);
    expect(h.live().map((t) => iso(t.at))).toEqual(["2026-12-11T17:06:00.000Z"]);
  });

  it("logs a skipped run and re-arms", () => {
    const { h } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } }, () => false);
    h.fireNext();
    expect(h.log.info).toHaveBeenCalledWith(expect.stringMatching(/fixer skipped, still running/));
    expect(h.live()).toHaveLength(1);
  });

  it("a run that throws does not stop the source's schedule", () => {
    const { h } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } }, () => { throw new Error("boom"); });
    h.fireNext();
    expect(h.log.error).toHaveBeenCalled();
    expect(h.live()).toHaveLength(1);
  });

  it("arms nothing for a disabled source or an invalid mask", () => {
    const { h } = setup({ fixer: { enabled: false, cron: "1-59/5 * * * *" }, oxr: { enabled: true, cron: "nonsense" } });
    expect(h.live()).toHaveLength(0);
    expect(h.log.info).toHaveBeenCalledWith(expect.stringMatching(/fixer disabled/));
    expect(h.log.error).toHaveBeenCalledWith(expect.stringMatching(/oxr/));
  });

  it("rearm replaces the source's timer with one for the new mask", () => {
    const { h, s, store } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } });
    const old = h.live()[0];
    store.fixer = { enabled: true, cron: "30 * * * *" };
    s.rearm("fixer");
    expect(old.cleared).toBe(true);
    expect(h.live().map((t) => iso(t.at))).toEqual(["2026-12-11T17:30:00.000Z"]);
  });

  it("rearm after disabling leaves no timer", () => {
    const { h, s, store } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" } });
    store.fixer = { enabled: false, cron: "1-59/5 * * * *" };
    s.rearm("fixer");
    expect(h.live()).toHaveLength(0);
  });

  it("stop clears every timer", () => {
    const { h, s } = setup({ fixer: { enabled: true, cron: "1-59/5 * * * *" }, oxr: { enabled: true, cron: "5 * * * *" } });
    s.stop();
    expect(h.live()).toHaveLength(0);
  });
});

describe("config for rates", () => {
  it("MAKOR_RATES_SCHEDULE: on arms, blank or unset does not, anything else is refused", () => {
    expect(getConfig({}).ratesSchedule).toBe(false);
    expect(getConfig({ MAKOR_RATES_SCHEDULE: " " }).ratesSchedule).toBe(false);
    expect(getConfig({ MAKOR_RATES_SCHEDULE: "on" }).ratesSchedule).toBe(true);
    expect(() => getConfig({ MAKOR_RATES_SCHEDULE: "yes" })).toThrow(/MAKOR_RATES_SCHEDULE/);
  });
  it("MAKOR_RATES_BASE_URL: unset is null, a URL gains its trailing slash, anything else is refused", () => {
    expect(getConfig({}).ratesBaseUrl).toBeNull();
    expect(getConfig({ MAKOR_RATES_BASE_URL: " " }).ratesBaseUrl).toBeNull();
    expect(getConfig({ MAKOR_RATES_BASE_URL: "https://rates.example/data" }).ratesBaseUrl).toBe("https://rates.example/data/");
    expect(getConfig({ MAKOR_RATES_BASE_URL: "https://rates.example/data/" }).ratesBaseUrl).toBe("https://rates.example/data/");
    expect(() => getConfig({ MAKOR_RATES_BASE_URL: "ftp://rates.example/" })).toThrow(/MAKOR_RATES_BASE_URL/);
    expect(() => getConfig({ MAKOR_RATES_BASE_URL: "not a url" })).toThrow(/MAKOR_RATES_BASE_URL/);
  });
  it("API_RATES_RATE_LIMIT_PER_MIN: 60 by default, 0 turns it off, garbage is refused", () => {
    expect(getConfig({}).apiRatesRateLimitPerMin).toBe(60);
    expect(getConfig({ API_RATES_RATE_LIMIT_PER_MIN: "0" }).apiRatesRateLimitPerMin).toBe(0);
    expect(() => getConfig({ API_RATES_RATE_LIMIT_PER_MIN: "many" })).toThrow(/API_RATES_RATE_LIMIT_PER_MIN/);
  });
});

describe("scheduleRateSources with a run further away than setTimeout allows", () => {
  it("never asks for a delay over 2^31-1 ms and runs only when the run is due", () => {
    // 2026-12-02: the next "0 0 1 * *" run is 2027-01-01 00:00 IST, ~29.9 days away.
    const h = harness("2026-12-02T10:00:00Z");
    const run = vi.fn(() => true);
    scheduleRateSources({ ids: ["boi"], settings: () => ({ enabled: true, cron: "0 0 1 * *" }), run, now: h.now, setTimer: h.setTimer, clearTimer: h.clearTimer, log: h.log });
    for (let i = 0; i < 3 && run.mock.calls.length === 0; i++) {
      const t = h.live()[0];
      expect(t.at - h.now().getTime()).toBeLessThanOrEqual(2 ** 31 - 1);
      h.fireNext();
    }
    expect(run).toHaveBeenCalledTimes(1);
    expect(h.now().toISOString()).toBe("2026-12-31T22:00:00.000Z");
    expect(h.live().map((t) => iso(t.at))).toHaveLength(1);
  });
});
