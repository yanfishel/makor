import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { navItems } from "@/components/app/nav-items";
import { RatesControls, RatesSourceEditor, editorKey } from "@/components/RatesPanel";
import { RatesSourcePanel, RatesView, type RatesViewSource } from "@/components/rates/RatesView";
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
  running: false, nextRuns: ["2026-12-11T17:06:00.000Z"], runsPerMonth: 8928, ...over,
});

describe("Settings → Rates", () => {
  it("keys each editor by its own stored settings, so saving one source keeps the others' unsaved edits", () => {
    const a = adminSource();
    expect(editorKey(a)).toBe(editorKey({ ...a, fetchedAt: "2026-12-11T18:00:00.000Z", running: true }));
    expect(editorKey(a)).not.toBe(editorKey({ ...a, cron: "*/10 * * * *" }));
    expect(editorKey(a)).not.toBe(editorKey({ ...a, url: "https://mirror.example/fixer.xml" }));
    expect(editorKey(a)).not.toBe(editorKey({ ...a, enabled: false }));
  });

  it("offers the rates tab to the admin only", () => {
    expect(resolveSettingsTabs("rates", false)).toEqual({ tabs: ["key", "engine", "storage", "registries"], initialTab: "key" });
    expect(resolveSettingsTabs("rates", true)).toEqual({ tabs: ["key", "engine", "storage", "registries", "rates"], initialTab: "rates" });
  });

  it("says when the server runs no schedule", () => {
    expect(render(<RatesControls schedule={false} baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={() => {}} />)).toContain("MAKOR_RATES_SCHEDULE");
    expect(render(<RatesControls schedule baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={() => {}} />)).not.toContain("MAKOR_RATES_SCHEDULE");
  });

  it("warns when the server names no base URL", () => {
    expect(render(<RatesControls schedule baseUrl={null} anyRunning={false} onRefreshAll={() => {}} />)).toContain("MAKOR_RATES_BASE_URL is not set");
    expect(render(<RatesControls schedule baseUrl="https://rates.example/data/" anyRunning={false} onRefreshAll={() => {}} />)).not.toContain("MAKOR_RATES_BASE_URL");
  });

  it("warns on a source with no address", () => {
    expect(render(<RatesSourceEditor source={adminSource({ url: "" })} locale="en" error={null} onSave={async () => true} onRefresh={() => {}} />)).toContain("No address");
    expect(render(<RatesSourceEditor source={adminSource()} locale="en" error={null} onSave={async () => true} onRefresh={() => {}} />)).not.toContain("No address");
  });

  it("shows a source's mask, its runs a month, the URL and a save error", () => {
    const html = render(<RatesSourceEditor source={adminSource()} locale="en" error="Not a valid schedule: bad field" onSave={async () => true} onRefresh={() => {}} />);
    expect(html).toContain('value="1-59/5 * * * *"');
    expect(html).toContain("8928 runs in a 31-day month");
    expect(html).toContain('value="https://rates.example/data/fixer.xml"');
    expect(html).toContain("Not a valid schedule: bad field");
  });

  it("shows the last run's error", () => {
    expect(render(<RatesSourceEditor source={adminSource({ status: "error", error: "HTTP 404" })} locale="en" error={null} onSave={async () => true} onRefresh={() => {}} />)).toContain("HTTP 404");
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
