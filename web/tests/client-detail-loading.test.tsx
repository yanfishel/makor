import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";

/* A static render runs no effect, so the page shows its first state: loading. */
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/routing", async (orig) => ({ ...(await orig<typeof import("@/i18n/routing")>()), useRouter: () => ({ push: () => {} }) }));
import { ClientDetail } from "@/components/clients/ClientDetail";

describe("a client page that has not loaded", () => {
  it("still has a page heading", () => {
    const html = renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><ClientDetail id="c1" /></NextIntlClientProvider>);
    expect(html).toMatch(/<h1[^>]*>Client<\/h1>/);
  });
});
