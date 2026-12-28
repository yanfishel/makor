import { describe, expect, it } from "vitest";
import { unstable_doesMiddlewareMatch as doesMiddlewareMatch, unstable_getResponseFromNextConfig as responseOf } from "next/experimental/testing/server";
import { config as middleware } from "@/middleware";
import { LEGACY_REDIRECTS, UNROUTABLE_REWRITES } from "@/lib/redirects";

const nextConfig = { redirects: async () => LEGACY_REDIRECTS, rewrites: async () => UNROUTABLE_REWRITES };
const guarded = (path: string) => doesMiddlewareMatch({ config: middleware, nextConfig, url: path });
const notFound = async (path: string) => {
  const to = (await responseOf({ url: `https://example.com${path}`, nextConfig })).headers.get("x-middleware-rewrite");
  return to !== null && new URL(to).pathname === "/_not-found";
};

describe("UNROUTABLE_REWRITES", () => {
  it("sends every path the middleware skips to the 404 page, before a page can ask Clerk who is calling", async () => {
    for (const p of ["/.env", "/wp-login.php", "/.env/app", "/x.php/terms", "/he/x.php", "/en/app/reports/a.b", "/_next", "/_nextfoo", "/_nextfoo/app"]) {
      expect(guarded(p), p).toBe(false);
      expect(await notFound(p), p).toBe(true);
    }
  });
  it("leaves alone every path the middleware does run on", async () => {
    for (const p of ["/", "/terms", "/he/terms", "/app/reports/user_1", "/api-reference", "/nope", "/api.json", "/api/nope", "/api/v1/documents/a.b"]) {
      expect(guarded(p), p).toBe(true);
      expect(await notFound(p), p).toBe(false);
    }
  });
  it("leaves Next's own assets to Next", async () => {
    for (const p of ["/_next/static/chunks/a.js", "/_next/image"]) expect(await notFound(p), p).toBe(false);
  });
  it("is wired as afterFiles, so real files still answer first", async () => {
    const { default: config } = await import("../next.config");
    expect(await config.rewrites!()).toEqual({ beforeFiles: [], afterFiles: UNROUTABLE_REWRITES, fallback: [] });
  });
});
