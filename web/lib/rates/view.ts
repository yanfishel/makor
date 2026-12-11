import { israelWallToInstant } from "@/lib/israel-time";
import type { RateSourceState } from "@/lib/rates/db";
import { RATE_SOURCES, type Direction, type RateSourceDef, type RateSourceId } from "@/lib/rates/sources";

/** A rate date (boi) counts from 00:00 on Israel's clock; a never-loaded source is stale. Computed on read, never stored. */
export function isStale(def: RateSourceDef, lastUpdate: string | null, now: Date): boolean {
  if (!lastUpdate) return true;
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastUpdate);
  const at = date ? israelWallToInstant(Number(date[1]), Number(date[2]), Number(date[3])) : Date.parse(lastUpdate);
  return now.getTime() - at > def.staleAfterMs;
}

/** One source as the public API and the page show it: snake_case, as the rest of /api/v1. */
export interface ApiRateSource {
  source: RateSourceId;
  base: "ILS" | "USD";
  direction: Direction;
  last_update: string | null;
  fetched_at: string | null;
  stale: boolean;
  /** The last run's error, null when it succeeded: next to old rows, how a client sees a failing source. */
  error: string | null;
}

export function toApiSource(state: RateSourceState, now: Date): ApiRateSource {
  const def = RATE_SOURCES[state.id];
  return { source: state.id, base: def.base, direction: def.direction, last_update: state.lastUpdate, fetched_at: state.fetchedAt, stale: isStale(def, state.lastUpdate, now), error: state.error };
}

/** What a source's chip says: a failed last run first, then never loaded, then stale. */
export type RateState = "current" | "stale" | "failed" | "never";

export function rateState(s: Pick<ApiRateSource, "fetched_at" | "stale" | "error">): RateState {
  if (s.error) return "failed";
  if (!s.fetched_at) return "never";
  return s.stale ? "stale" : "current";
}
