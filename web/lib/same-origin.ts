import type { AuthMode } from "@/lib/config";

/** Methods that change nothing here (every GET handler only reads), so they are answered whatever page asks. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function parseOrigin(origin: string): URL | null {
  try { return new URL(origin); } catch { return null; }  // `Origin: null` (a sandboxed frame, a file) lands here
}

/**
 * Whether a request authenticated by nothing but the browser may proceed: the CSRF check. A page cannot
 * forge its `Origin`, and browsers send one with every method that is not safe.
 *
 * clerk mode compares with the site's own origin exactly, scheme and port included. `SameSite=Lax` already
 * keeps the session cookie from other sites, but a sibling subdomain counts as the same site. No `Origin`
 * is refused too: only a browser holds the cookie, scripts use API keys.
 *
 * none mode has no cookie: whoever reaches the port is the local user, so any web page open on that machine
 * could write to it. The instance is opened by several names (localhost, 127.0.0.1, a LAN address), so the
 * request's own `Host` counts as well as the configured origin. No `Origin` passes: that is the documented
 * keyless curl, not a browser.
 */
export function sameOriginAllowed(request: Request, authMode: AuthMode, siteUrl: string): boolean {
  if (SAFE_METHODS.has(request.method)) return true;
  const header = request.headers.get("origin");
  if (header === null) return authMode === "none";
  const origin = parseOrigin(header);
  if (!origin) return false;
  if (origin.origin === new URL(siteUrl).origin) return true;
  return authMode === "none" && origin.host === request.headers.get("host");
}
