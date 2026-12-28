import { BlockList, isIP } from "node:net";
import { perMinute } from "@/lib/config";
import { json } from "@/lib/http";
import { RateLimiter } from "@/lib/rate-limit";

/**
 * A page view costs up to six requests here (the page, a locale redirect, prefetched links) and an office shares
 * one address: 300 a minute is some fifty views, and still holds one address to five rendered pages a second.
 */
const DEFAULT_PER_MINUTE = 300;

/** Loopback, private and link-local ranges: never a visitor's own address, only a proxy or a container gateway. */
const INTERNAL = new BlockList();
for (const [net, bits] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8], ["169.254.0.0", 16]] as const) INTERNAL.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]] as const) INTERNAL.addSubnet(net, bits, "ipv6");

/** The /64 an IPv6 address sits in: one subscriber holds at least that much, so a single address limits nobody. */
function ipv6Network(address: string): string {
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(8 - left.length - right.length, 0)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * Whose budget a request spends, or null when the address says nothing about the visitor. Only the LAST
 * X-Forwarded-For entry counts: Caddy writes it from the connection, and anything before it is the caller's
 * own claim. An internal address means a hop hid the visitor (Docker does so to IPv6 on an IPv4-only network):
 * limiting it would make every such visitor share one budget, so it is let through.
 */
export function visitorNetwork(headers: Headers): string | null {
  const last = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  const address = last.replace(/^::ffff:(?=\d+\.)/i, "");
  const family = isIP(address);
  if (family === 0 || INTERNAL.check(address, family === 4 ? "ipv4" : "ipv6")) return null;
  return family === 4 ? address : ipv6Network(address);
}

export function anonRateLimitPerMin(env: Partial<NodeJS.ProcessEnv> = process.env): number {
  return perMinute(env, "ANON_RATE_LIMIT_PER_MIN", DEFAULT_PER_MINUTE);
}

const visitors = new RateLimiter();

/** A 429 when the request's address has spent the budget of callers nobody knows, else null. Decided before anything is rendered or read. */
export function anonLimited(request: Request, isApi: boolean, limiter: RateLimiter = visitors, limit: number = anonRateLimitPerMin()): Response | null {
  if (limit === 0) return null;
  const who = visitorNetwork(request.headers);
  if (who === null) return null;
  const taken = limiter.take(who, limit);
  if (taken.ok) return null;
  const headers = { "Retry-After": String(taken.retryAfterSec), "Cache-Control": "no-store" };
  if (!isApi) return new Response(`Too many requests. Try again in ${taken.retryAfterSec} s.\n`, { status: 429, headers: { "content-type": "text/plain; charset=utf-8", ...headers } });
  return json(429, { error: "RATE_LIMITED", detail: `At most ${limit} requests a minute without a key or a sign-in — retry in ${taken.retryAfterSec} s`, retry_after: taken.retryAfterSec }, headers);
}
