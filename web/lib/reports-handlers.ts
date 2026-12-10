import { requireAdmin } from "@/lib/admin-handlers";
import { getClient } from "@/lib/clients";
import { requireOwner } from "@/lib/clients-handlers";
import { apiError, json } from "@/lib/http";
import { parsePage } from "@/lib/paging";
import { adminOverview, defaultPeriod, ownerReport, reportDocuments, type Period } from "@/lib/reports";
import type { ReadDeps } from "@/lib/usage-handlers";

const now = (d: ReadDeps) => (d.now ?? (() => new Date()))();

/** A real calendar day written YYYY-MM-DD (2026-02-30 is not one). */
function isDay(v: string): boolean {
  const t = Date.parse(`${v}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** `from` / `to` default to this month's bounds; a malformed day or `from` after `to` is 400 INVALID_PERIOD. */
function periodOf(request: Request, deps: ReadDeps): Period | Response {
  const q = new URL(request.url).searchParams;
  const def = defaultPeriod(now(deps));
  const from = q.get("from") ?? def.from;
  const to = q.get("to") ?? def.to;
  if (!isDay(from) || !isDay(to) || from > to) return apiError(400, "INVALID_PERIOD", "from and to must be days (YYYY-MM-DD), from not after to");
  return { from, to };
}

const OWN = "own";
const clientParam = (request: Request): string => new URL(request.url).searchParams.get("client") || OWN;
const pageParam = (request: Request) => parsePage(new URL(request.url).searchParams.get("page"));

/** GET — the signed-in admin's or manager's own documents, each client and the total. */
export const handleOwnerReport = (request: Request, deps: ReadDeps) => requireOwner(request, deps, (p) => {
  const period = periodOf(request, deps);
  return period instanceof Response ? period : json(200, { period, ...ownerReport(deps.db, p.userId, period) });
});

/** GET ?client=<id>|own&page= — one scope's documents; a client that is not the caller's is 404 (a deleted one still has its history). */
export const handleOwnerDocuments = (request: Request, deps: ReadDeps) => requireOwner(request, deps, (p) => {
  const period = periodOf(request, deps);
  if (period instanceof Response) return period;
  const client = clientParam(request);
  if (client !== OWN && !getClient(deps.db, p.userId, client, { includeDeleted: true })) return apiError(404, "NOT_FOUND");
  return json(200, { period, ...reportDocuments(deps.db, { userId: p.userId, clientId: client === OWN ? null : client }, period, pageParam(request)) });
});

/** GET — every owner's totals: the admin, each manager, and a deleted manager's group. */
export const handleAdminOverview = (request: Request, deps: ReadDeps) => requireAdmin(request, deps, () => {
  const period = periodOf(request, deps);
  return period instanceof Response ? period : json(200, { period, ...adminOverview(deps.db, period) });
});

/** GET — one owner's report, read-only; the id may belong to a manager whose account is gone. */
export const handleAdminOwnerReport = (request: Request, ownerId: string, deps: ReadDeps) => requireAdmin(request, deps, () => {
  const period = periodOf(request, deps);
  return period instanceof Response ? period : json(200, { period, ...ownerReport(deps.db, ownerId, period) });
});

/** GET ?client=<id>|own&page= — an owner's documents; a client that is not this owner's is 404. Client rows are only soft-deleted, so a deleted manager's clients still carry their owner_id. */
export const handleAdminOwnerDocuments = (request: Request, ownerId: string, deps: ReadDeps) => requireAdmin(request, deps, () => {
  const period = periodOf(request, deps);
  if (period instanceof Response) return period;
  const client = clientParam(request);
  if (client !== OWN && !getClient(deps.db, ownerId, client, { includeDeleted: true })) return apiError(404, "NOT_FOUND");
  return json(200, { period, ...reportDocuments(deps.db, { userId: ownerId, clientId: client === OWN ? null : client }, period, pageParam(request)) });
});
