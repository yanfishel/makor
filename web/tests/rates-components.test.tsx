import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { navItems } from "@/components/app/nav-items";
import { RateSourceForm, RatesControls, RatesTable, describeSchedule, formPatch } from "@/components/RatesPanel";
import { RatesSourcePanel, RatesView, downloadHref, sourceJson, type RatesViewSource } from "@/components/rates/RatesView";
import { resolveSettingsTabs } from "@/components/SettingsPanel";
import type { AdminRateSource } from "@/lib/rates-handlers";
import { rateState } from "@/lib/rates/view";
import { rateSourceTone } from "@/lib/status-tone";
import { TooltipProvider } from "@/components/ui/tooltip";

const render = (node: ReactNode) => renderToStaticMarkup(
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><TooltipProvider>{node}</TooltipProvider></NextIntlClientProvider>,
);

const boi: RatesViewSource = {
  source: "boi", base: "ILS", direction: "base_per_unit", last_update: "2026-12-11", fetched_at: "2026-12-11T17:20:01.000Z", stale: false, error: null, count: 1,
  rates: [{ code: "JPY", name: null, unit: 100, rate: 2.0657 }],
};
const fixer: RatesViewSource = {
  source: "fixer", base: "ILS", direction: "units_per_base", last_update: "2026-12-11T17:00:02Z", fetched_at: "2026-12-11T17:01:00.000Z", stale: true, error: "HTTP 502", count: 1,
  rates: [{ code: "AED", name: "UAE Dirham", unit: 1, rate: 1.105206 }],
};
const never: RatesViewSource = { source: "oxr", base: "ILS", direction: "units_per_base", last_update: null, fetched_at: null, stale: true, error: null, count: null, rates: [] };

describe("rate state and tone", () => {
  it("names the state a source is in", () => {
    expect(rateState(boi)).toBe("current");
    expect(rateState({ ...boi, stale: true })).toBe("stale");
    expect(rateState(fixer)).toBe("failed");
    expect(rateState(never)).toBe("never");
  });
  it("colours it through the status tones", () => {
    expect([rateSourceTone("current"), rateSourceTone("stale"), rateSourceTone("failed"), rateSourceTone("never")]).toEqual(["success", "warning", "destructive", "neutral"]);
  });
});

describe("RatesSourcePanel", () => {
  it("shows boi's unit 100, the rate as published, and the rate date", () => {
    const html = render(<RatesSourcePanel source={boi} locale="en" isAdmin={false} />);
    expect(html).toContain("JPY");
    expect(html).toMatch(/>100</);
    expect(html).toContain("2.0657");
    expect(html).toContain("11.12.2026");
    expect(html).toContain("Price in ILS of the stated unit of each currency");
    expect(html).toContain("current");
  });

  it("shows a failed source's error next to its old rows", () => {
    const html = render(<RatesSourcePanel source={fixer} locale="en" isAdmin={false} />);
    expect(html).toContain("last fetch failed");
    expect(html).toContain("HTTP 502");
    expect(html).toContain("UAE Dirham");
    expect(html).toContain("1.105206");
  });

  it("shows why a source never loaded when its fetch failed", () => {
    const html = render(<RatesSourcePanel source={{ ...never, error: "HTTP 404" }} locale="en" isAdmin={false} />);
    expect(html).toContain("Not loaded yet");
    expect(html).toContain("Last fetch failed: HTTP 404");
  });

  it("shows an empty state for a source never loaded, with the settings link for the admin only", () => {
    expect(render(<RatesSourcePanel source={never} locale="en" isAdmin />)).toContain("Not loaded yet");
    expect(render(<RatesSourcePanel source={never} locale="en" isAdmin />)).toContain("tab=rates");
    expect(render(<RatesSourcePanel source={never} locale="en" isAdmin={false} />)).not.toContain("tab=rates");
  });
});

describe("flags, JSON and downloads", () => {
  const crypto: RatesViewSource = { ...fixer, source: "coinmarket", base: "USD", direction: "base_per_unit", error: null, stale: false, rates: [{ code: "BTC", name: "Bitcoin", unit: 1, rate: 46709.77 }] };

  it("puts the country's flag before a currency code, and keeps the space for a code without one in a table that has flags", () => {
    const html = render(<RatesSourcePanel source={{ ...boi, rates: [...boi.rates, { code: "XAF", name: null, unit: 1, rate: 0.006 }] }} locale="en" isAdmin={false} />);
    expect(html).toMatch(/fi fi-jp[^>]*><\/span>[\s\S]*?JPY/);
    expect(html.match(/data-flag="none"/g)).toHaveLength(1);
  });

  it("shows no flag and no space in the crypto table, even for a ticker that is also a currency code", () => {
    const btc = render(<RatesSourcePanel source={{ ...crypto, rates: [...crypto.rates, { code: "MNT", name: "Mantle", unit: 1, rate: 0.8 }] }} locale="en" isAdmin={false} />);
    expect(btc).not.toContain("fi fi-");
    expect(btc).not.toContain('data-flag="none"');
  });

  it("offers the JSON view and a Download menu, beside the direction line, with the dates on a second line", () => {
    const html = render(<RatesSourcePanel source={boi} locale="en" isAdmin={false} />);
    expect(html).toContain(">JSON<");
    expect(html).toContain(">Download<");
    const direction = html.indexOf("Price in ILS");
    expect(direction).toBeGreaterThan(-1);
    // left column: the direction line, the dates line under it; the buttons after it, on the right
    expect(html.indexOf("Source updated")).toBeGreaterThan(direction);
    expect(html.indexOf(">JSON<")).toBeGreaterThan(html.indexOf("Source updated"));
    expect(downloadHref("boi", "xml")).toBe("/api/v1/rates/boi?format=xml&download=1");
    expect(downloadHref("boi", "json")).toBe("/api/v1/rates/boi?format=json&download=1");
  });

  it("shows in the JSON view exactly what the API answers", () => {
    expect(JSON.parse(sourceJson(boi))).toEqual({
      source: "boi", base: "ILS", direction: "base_per_unit", last_update: "2026-12-11", fetched_at: "2026-12-11T17:20:01.000Z", stale: false, error: null,
      rates: [{ code: "JPY", name: null, unit: 100, rate: 2.0657 }],
    });
  });

  it("credits flag-icons", () => {
    expect(render(<RatesView sources={[boi]} locale="en" isAdmin={false} />)).toContain("flag-icons");
  });
});

describe("RatesView", () => {
  it("has one tab per source and credits the providers", () => {
    const html = render(<RatesView sources={[boi, fixer, never]} locale="en" isAdmin={false} />);
    for (const label of ["Bank of Israel", "Fixer", "Open Exchange Rates"]) expect(html).toContain(label);
    expect(html).toContain("CoinMarketCap. Reference information only");
  });
});

const adminSource = (over: Partial<AdminRateSource> = {}): AdminRateSource => ({
  id: "fixer", enabled: true, cron: "1-59/5 * * * *", url: "https://rates.example/data/fixer.xml", status: "ok",
  lastUpdate: "2026-12-11T17:00:02Z", fetchedAt: "2026-12-11T17:01:00.000Z", rowCount: 174, error: null, errorAt: null, durationMs: 120,
  running: false, baselineReset: false, nextRuns: ["2026-12-11T17:06:00.000Z"], runsPerMonth: 8928, defaultUrl: "https://rates.example/data/fixer.xml", ...over,
});

const noop = () => {};

describe("Settings → Rates", () => {
  it("offers the rates tab to the admin only", () => {
    expect(resolveSettingsTabs("rates", false)).toEqual({ tabs: ["key", "engine", "storage", "registries"], initialTab: "key" });
    expect(resolveSettingsTabs("rates", true)).toEqual({ tabs: ["key", "engine", "storage", "registries", "rates"], initialTab: "rates" });
  });

  it("says when the server runs no schedule", () => {
    expect(render(<RatesControls schedule={false} baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={noop} />)).toContain("MAKOR_RATES_SCHEDULE");
    expect(render(<RatesControls schedule baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={noop} />)).not.toContain("MAKOR_RATES_SCHEDULE");
  });

  it("warns when the server names no base URL", () => {
    expect(render(<RatesControls schedule baseUrl={null} anyRunning={false} onRefreshAll={noop} />)).toContain("MAKOR_RATES_BASE_URL is not set");
    expect(render(<RatesControls schedule baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={noop} />)).not.toContain("MAKOR_RATES_BASE_URL");
  });
});

describe("the sources table", () => {
  const table = (sources: AdminRateSource[]) => render(<RatesTable sources={sources} locale="en" onRefresh={noop} onEdit={noop} />);

  it("shows one row per source: its status, its schedule in words, its last fetch, refresh and edit", () => {
    const html = table([adminSource(), adminSource({ id: "oxr", cron: "5 * * * *", rowCount: 167 })]);
    expect(html).toContain("Fixer");
    expect(html).toContain("Every 5 min from :01");
    expect(html).toContain("Every hour at :05");
    expect(html).toContain("174 rates");
    expect(html).toContain("120ms");
    expect(html.match(/aria-label="Refresh/g)).toHaveLength(2);
    expect(html.match(/>Edit</g)).toHaveLength(2);
  });

  it("says Off for a source that is not scheduled, and shows a failed run's error in its row", () => {
    const html = table([adminSource({ enabled: false, status: "error", error: "HTTP 404" })]);
    expect(html).toContain(">Off<");
    expect(html).toContain("HTTP 404");
  });

  it("warns in the row of a source with no address", () => {
    expect(table([adminSource({ url: "", defaultUrl: "" })])).toContain("No address");
    expect(table([adminSource()])).not.toContain("No address");
  });

  it("shows a custom mask as itself", () => {
    expect(table([adminSource({ cron: "0 9 * * 1-5" })])).toContain("0 9 * * 1-5");
  });
});

describe("the edit dialog's form", () => {
  const form = (source: AdminRateSource, error: string | null = null) =>
    render(<RateSourceForm source={source} locale="en" error={error} busy={false} onSave={noop} onCancel={noop} />);

  it("opens on the preset the stored mask is, with its fields and a one-line preview", () => {
    const html = form(adminSource());
    expect(html).toMatch(/<option value="minutes" selected="">/);
    expect(html).toMatch(/<option value="5" selected="">/);
    expect(html).toContain('value="1"');
    expect(html).toContain("8928 runs in a 31-day month");
    expect(html).not.toContain('value="1-59/5 * * * *"');
  });

  it("opens a mask that is no preset as a custom mask", () => {
    const html = form(adminSource({ cron: "0 9 * * 1-5" }));
    expect(html).toMatch(/<option value="custom" selected="">/);
    expect(html).toContain('value="0 9 * * 1-5"');
  });

  it("keeps the address in a collapsed Address section that names the default", () => {
    const html = form(adminSource());
    expect(html).toMatch(/<details(?![^>]*open)/);
    expect(html).toContain("Default: https://rates.example/data/fixer.xml");
  });

  it("says when a saved address replaces the default, and when there is no default", () => {
    expect(form(adminSource({ url: "https://mirror.example/fixer.xml" }))).toContain("reads a saved address");
    expect(form(adminSource({ url: "", defaultUrl: "" }))).toContain("No default address");
  });

  it("shows the server's refusal", () => {
    expect(form(adminSource(), "Not a valid schedule: bad field")).toContain("Not a valid schedule: bad field");
  });
});

describe("formPatch", () => {
  const s = adminSource();
  it("sends nothing when nothing changed", () => {
    expect(formPatch(s, { enabled: true, mask: "1-59/5 * * * *", url: s.url })).toEqual({});
  });
  it("sends only what changed", () => {
    expect(formPatch(s, { enabled: false, mask: "*/10 * * * *", url: s.url })).toEqual({ enabled: false, cron: "*/10 * * * *" });
    expect(formPatch(s, { enabled: true, mask: s.cron, url: "https://mirror.example/fixer.xml" })).toEqual({ url: "https://mirror.example/fixer.xml" });
  });
  it("drops a saved address when the field is back to the default or emptied", () => {
    const saved = adminSource({ url: "https://mirror.example/fixer.xml" });
    expect(formPatch(saved, { enabled: true, mask: s.cron, url: saved.defaultUrl })).toEqual({ url: null });
    expect(formPatch(saved, { enabled: true, mask: s.cron, url: " " })).toEqual({ url: null });
  });
});

describe("describeSchedule", () => {
  const t = (key: string, v?: Record<string, string | number>) => `${key}${v ? JSON.stringify(v) : ""}`;
  it("names each preset with padded minutes", () => {
    expect(describeSchedule(t, "1-59/5 * * * *")).toBe('desc.minutesFrom{"every":5,"from":"01"}');
    expect(describeSchedule(t, "*/15 * * * *")).toBe('desc.minutes{"every":15}');
    expect(describeSchedule(t, "10 */2 * * *")).toBe('desc.hours{"every":2,"minute":"10"}');
    expect(describeSchedule(t, "5 3 * * *")).toBe('desc.daily{"time":"03:05"}');
    expect(describeSchedule(t, "0 9 * * 1-5")).toBeNull();
  });
});

describe("navigation", () => {
  it("lists the rates page for every role, right after the registries", () => {
    for (const role of ["admin", "manager", "user"] as const) {
      const hrefs = navItems(role, (k) => k).map((i) => i.href);
      expect(hrefs[hrefs.indexOf("/app/registries") + 1]).toBe("/app/rates");
    }
  });
});
