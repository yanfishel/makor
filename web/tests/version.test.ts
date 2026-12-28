import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import { Signature } from "@/components/Signature";
import { TooltipProvider } from "@/components/ui/tooltip";
import { releaseUrl, versionNumber } from "@/lib/version";

const render = (version: string) => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(Signature, { labels: en.signature, locale: "en", version })));

describe("version", () => {
  it("drops the tag's v for the header and links the tag's notes", () => {
    expect(versionNumber("v1.2.0")).toBe("1.2.0");
    expect(versionNumber("dev")).toBe("dev");
    expect(releaseUrl("v1.2.0")).toBe("https://github.com/yanfishel/makor/releases/tag/v1.2.0");
    expect(releaseUrl("dev")).toBeNull();
  });
  it("links a release beside the copyright, and shows a dev build as plain text", () => {
    expect(render("v1.2.0")).toContain('href="https://github.com/yanfishel/makor/releases/tag/v1.2.0"');
    expect(render("dev")).toContain("<bdi>dev</bdi>");
    expect(render("dev")).not.toContain("/releases/");
  });
  it("reaches every /api/v1 route: each handler they wire goes through withApiPrincipal", () => {
    const root = path.join(__dirname, "..");
    const lib = readdirSync(path.join(root, "lib")).filter((f) => f.endsWith("-handler.ts") || f.endsWith("-handlers.ts")).map((f) => readFileSync(path.join(root, "lib", f), "utf8")).join("\n");
    const v1 = path.join(root, "app/api/v1");
    const handlers = readdirSync(v1, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("route.ts"))
      .flatMap((f) => [...readFileSync(path.join(v1, f), "utf8").matchAll(/=> (handle\w+)\(/g)].map((m) => m[1]));
    expect(handlers.length).toBeGreaterThanOrEqual(11);
    for (const h of handlers) expect(lib, h).toMatch(new RegExp(`export const ${h} = [^\\n]*withApiPrincipal\\(`));
  });
});
