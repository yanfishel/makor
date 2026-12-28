import { describe, expect, it } from "vitest";
import { anonLimited, anonRateLimitPerMin, visitorNetwork } from "@/lib/anon-limit";
import { RateLimiter } from "@/lib/rate-limit";

const from = (forwarded?: string) => new Request("http://web:3000/api/v1/usage", { headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded } });
const network = (forwarded?: string) => visitorNetwork(from(forwarded).headers);

describe("visitorNetwork", () => {
  it("takes the last entry, the proxy's own, never what the caller claims before it", () => {
    expect(network("203.0.113.7")).toBe("203.0.113.7");
    expect(network("198.51.100.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(network("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });
  it("counts an IPv6 address as its /64, however it is written", () => {
    for (const a of ["2001:db8:1:2::1", "2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd", "2001:DB8:1:2:0:0:0:9"]) expect(network(a)).toBe("2001:db8:1:2::/64");
    expect(network("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(network("2001:db8:1:3::1")).not.toBe(network("2001:db8:1:2::1"));
  });
  it("knows no visitor behind an internal, missing or malformed address", () => {
    for (const a of [undefined, "", "unknown", "127.0.0.1", "::1", "10.0.0.1", "172.18.0.1", "192.168.1.5", "::ffff:172.18.0.1", "fd00::1", "fe80::1", "203.0.113.7, 172.18.0.1"]) expect(network(a), String(a)).toBeNull();
    expect(network("172.32.0.1")).toBe("172.32.0.1");
  });
});

describe("anonLimited", () => {
  it("refuses an address over its budget and leaves the others alone", async () => {
    const limiter = new RateLimiter(() => 0);
    for (let i = 0; i < 2; i++) expect(anonLimited(from("203.0.113.7"), true, limiter, 2)).toBeNull();
    const refused = anonLimited(from("198.51.100.99, 203.0.113.7"), true, limiter, 2)!;
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("30");
    expect(await refused.json()).toMatchObject({ error: "RATE_LIMITED", retry_after: 30 });
    expect(anonLimited(from("203.0.113.8"), true, limiter, 2)).toBeNull();
  });
  it("answers a page in plain text", () => {
    const limiter = new RateLimiter(() => 0);
    anonLimited(from("203.0.113.7"), false, limiter, 1);
    const refused = anonLimited(from("203.0.113.7"), false, limiter, 1)!;
    expect(refused.status).toBe(429);
    expect(refused.headers.get("content-type")).toContain("text/plain");
  });
  it("lets an unknown address and a limit of 0 through", () => {
    const limiter = new RateLimiter(() => 0);
    for (let i = 0; i < 5; i++) {
      expect(anonLimited(from("172.18.0.1"), true, limiter, 1)).toBeNull();
      expect(anonLimited(from("203.0.113.7"), true, limiter, 0)).toBeNull();
    }
    expect(limiter.size).toBe(0);
  });
  it("ANON_RATE_LIMIT_PER_MIN: 300 by default, 0 turns it off, garbage is refused", () => {
    expect(anonRateLimitPerMin({})).toBe(300);
    expect(anonRateLimitPerMin({ ANON_RATE_LIMIT_PER_MIN: "0" })).toBe(0);
    expect(() => anonRateLimitPerMin({ ANON_RATE_LIMIT_PER_MIN: "many" })).toThrow(/ANON_RATE_LIMIT_PER_MIN/);
  });
});
