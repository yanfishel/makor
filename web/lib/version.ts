import { GITHUB_URL } from "@/lib/links";

/** What a build that no release made reports. */
export const DEV_VERSION = "dev";

/** The response header that carries the version, on /api/v1/* and only once the caller is known. */
export const VERSION_HEADER = "X-Makor-Version";

/** The header's value: the release tag without its "v" (`v1.2.0` → `1.2.0`), or `dev`. */
export const versionNumber = (version: string): string => version.replace(/^v(?=\d)/, "");

/** The release's notes on GitHub; null for a dev build, which has none. */
export const releaseUrl = (version: string): string | null =>
  version === DEV_VERSION ? null : `${GITHUB_URL}/releases/tag/${encodeURIComponent(version)}`;
