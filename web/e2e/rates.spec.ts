import { expect, test } from "@playwright/test";

// Against a running dev stack. Never presses Refresh: that would fetch currency's live files.
// Asserts only what holds whether or not the sources were loaded.
const SOURCES = ["Bank of Israel", "Fixer", "Open Exchange Rates", "Frankfurter", "CoinMarketCap"];

test("rates: the page, the admin's settings tab and the API answer render", async ({ page }) => {
  await page.goto("/app/rates");
  await expect(page.getByRole("heading", { name: "Exchange rates", level: 1 })).toBeVisible();
  for (const name of SOURCES) await expect(page.getByRole("tab", { name })).toBeVisible();

  // The local user is the admin, so the Rates tab is there.
  await page.goto("/app/settings?tab=rates");
  await expect(page.getByRole("button", { name: /Refresh all|Refreshing/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(5);
  // A source's settings open in a dialog: the schedule as a preset, the address folded away. Cancel saves nothing.
  await page.getByRole("row", { name: /Fixer/ }).getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Schedule", { exact: true })).toBeVisible();
  await expect(dialog.getByText("runs in a 31-day month")).toBeVisible();
  await expect(dialog.getByText("Address", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  // A fresh key reads the list; the key is revoked afterwards so runs do not pile keys up.
  const created = await page.request.post("/api/keys", { data: { name: `e2e-rates-${Date.now()}` } });
  expect(created.status()).toBe(201);
  const { token, key } = (await created.json()) as { token: string; key: { id: string } };
  try {
    const res = await page.request.get("/api/v1/rates", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { sources: { source: string; direction: string }[] };
    expect(body.sources.map((s) => s.source)).toEqual(["boi", "fixer", "oxr", "frankfurter", "coinmarket"]);
    expect(body.sources[0].direction).toBe("base_per_unit");
    expect((await page.request.get("/api/v1/rates/nope", { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(404);
    expect((await page.request.get("/api/v1/rates/boi?format=yaml", { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(400);
  } finally {
    await page.request.delete(`/api/keys/${key.id}`);
  }
});
