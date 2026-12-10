import { and, count, desc, eq, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { apiKeys, clients, documents, users } from "@/lib/db/schema";
import { PENDING_STATUS, scopeWhere, type DocumentMeta, type Scope } from "@/lib/documents";
import type { KeySource } from "@/lib/mode";
import { PAGE_SIZE, clampPage } from "@/lib/paging";
import type { KeyPolicy, Role } from "@/lib/users";

/** Inclusive UTC calendar days (YYYY-MM-DD), the same bounds as the documents list's date filter. */
export interface Period { from: string; to: string }

export type Payer = KeySource | "unknown";

/** A row with no key_source (written before the column existed, or a refusal, which nobody paid for) is
 * shown under its mode (spec, "Which key pays"): trial is the trial, byok the owner's key, local the local
 * engine. "unknown" is left for a mode that says nothing either. */
const PAYER_OF_MODE = new Map<string, Payer>([["trial", "trial"], ["byok", "owner"], ["local", "local"]]);
export const payerOf = (keySource: string | null, mode: string | null): Payer =>
  (keySource as KeySource | null) ?? PAYER_OF_MODE.get(mode ?? "") ?? "unknown";
export interface PayerTotals { docs: number; costUsd: number | null }

/**
 * `ok` = status 200, `pending` = 102, `failed` = every other status. Tokens are summed over every row
 * of the period. `costUsd` is the sum of the stored non-null cost_usd (null when no row is priced).
 * `unpriced` counts rows with a null cost_usd AND status 200 — an unpriced SUCCESS (a local model or an
 * unknown model); failed and pending rows never carry a cost, so they are not "unpriced".
 */
export interface Totals {
  docs: number; ok: number; failed: number; pending: number;
  tokensIn: number; tokensOut: number; tokensCached: number;
  costUsd: number | null; unpriced: number;
  byPayer: Partial<Record<Payer, PayerTotals>>;
}

export interface ReportRow { clientId: string | null; name: string | null; deleted: boolean; totals: Totals; lastDocumentAt: string | null }

const periodWhere = (p: Period): SQL => and(
  gte(documents.createdAt, `${p.from}T00:00:00.000Z`),
  lte(documents.createdAt, `${p.to}T23:59:59.999Z`),
)!;

const emptyTotals = (): Totals => ({ docs: 0, ok: 0, failed: 0, pending: 0, tokensIn: 0, tokensOut: 0, tokensCached: 0, costUsd: null, unpriced: 0, byPayer: {} });

const addCost = (a: number | null, b: number | null): number | null => (b === null ? a : (a ?? 0) + b);

/** One bucket per (owner, client, key_source, mode): the only aggregation the database does; everything else folds these. */
interface Bucket {
  userId: string; clientId: string | null; keySource: string | null; mode: string;
  docs: number; ok: number; pending: number; tokensIn: number; tokensOut: number; tokensCached: number;
  costUsd: number | null; unpriced: number; last: string | null;
}

function buckets(db: Db, where: SQL): Bucket[] {
  const sum = (c: SQL) => sql<number>`coalesce(sum(${c}), 0)`;
  return db.select({
    userId: documents.userId, clientId: documents.clientId, keySource: documents.keySource, mode: documents.mode,
    docs: count(),
    ok: sum(sql`${documents.status} = 200`),
    pending: sum(sql`${documents.status} = ${PENDING_STATUS}`),
    tokensIn: sum(sql`${documents.tokensIn}`), tokensOut: sum(sql`${documents.tokensOut}`), tokensCached: sum(sql`${documents.tokensCached}`),
    costUsd: sql<number | null>`sum(${documents.costUsd})`,
    unpriced: sum(sql`${documents.costUsd} is null and ${documents.status} = 200`),
    last: sql<string | null>`max(${documents.createdAt})`,
  }).from(documents).where(where).groupBy(documents.userId, documents.clientId, documents.keySource, documents.mode).all();
}

function fold(rows: Bucket[]): { totals: Totals; last: string | null } {
  const t = emptyTotals();
  let last: string | null = null;
  for (const b of rows) {
    t.docs += b.docs; t.ok += b.ok; t.pending += b.pending; t.failed += b.docs - b.ok - b.pending;
    t.tokensIn += b.tokensIn; t.tokensOut += b.tokensOut; t.tokensCached += b.tokensCached;
    t.costUsd = addCost(t.costUsd, b.costUsd); t.unpriced += b.unpriced;
    const payer = payerOf(b.keySource, b.mode);
    const p = t.byPayer[payer] ?? { docs: 0, costUsd: null };
    p.docs += b.docs; p.costUsd = addCost(p.costUsd, b.costUsd);
    t.byPayer[payer] = p;
    if (b.last && (!last || b.last > last)) last = b.last;
  }
  return { totals: t, last };
}

/** Totals over several buckets' worth of rows (a total line); the date of the newest document is dropped. */
const totalOf = (rows: Bucket[]): Totals => fold(rows).totals;

/** The owner's own documents, each of their clients and the total, for the period. A client is listed when
 * it has a document in the period or is not deleted. */
export function ownerReport(db: Db, ownerId: string, period: Period): { own: ReportRow; clients: ReportRow[]; total: Totals } {
  const rows = buckets(db, and(eq(documents.userId, ownerId), periodWhere(period))!);
  const row = (clientId: string | null, name: string | null, deleted: boolean): ReportRow => {
    const { totals, last } = fold(rows.filter((b) => b.clientId === clientId));
    return { clientId, name, deleted, totals, lastDocumentAt: last };
  };
  const list = db.select().from(clients).where(eq(clients.ownerId, ownerId)).orderBy(clients.name, clients.id).all()
    .map((c) => row(c.id, c.name, c.deletedAt !== null))
    .filter((r) => !r.deleted || r.totals.docs > 0);
  return { own: row(null, null, false), clients: list, total: totalOf(rows) };
}

/** One row of a report's document list: only what its columns render (the status tooltip shows errorCode) and the
 * resolved payer. Data minimisation: the registries summary, sefach, mode, source and latency stay on the server. */
export type ReportDocument = Pick<DocumentMeta, "id" | "createdAt" | "status" | "docType" | "verdict" | "backend" | "model"
  | "tokensIn" | "tokensOut" | "tokensCached" | "costUsd" | "errorCode"> & { keyName: string | null; payer: Payer };

/** The report's document list: metadata only (result_enc is never selected), newest first, 20 a page. */
export function reportDocuments(db: Db, scope: Scope, period: Period, page: number): { items: ReportDocument[]; total: number; page: number } {
  const where = and(scopeWhere(scope), periodWhere(period))!;
  const total = db.select({ n: count() }).from(documents).where(where).get()?.n ?? 0;
  const shown = clampPage(Math.max(1, page), total);
  const rows = db.select({
    id: documents.id, createdAt: documents.createdAt, status: documents.status, docType: documents.docType, verdict: documents.verdict,
    backend: documents.backend, model: documents.model,
    tokensIn: documents.tokensIn, tokensOut: documents.tokensOut, tokensCached: documents.tokensCached,
    costUsd: documents.costUsd, errorCode: documents.errorCode,
    keyName: apiKeys.name, keySource: documents.keySource, mode: documents.mode,
  }).from(documents).leftJoin(apiKeys, eq(apiKeys.id, documents.apiKeyId)).where(where)
    .orderBy(desc(documents.createdAt), desc(documents.id)).limit(PAGE_SIZE).offset((shown - 1) * PAGE_SIZE).all();
  return { items: rows.map(({ keySource, mode, ...r }) => ({ ...r, payer: payerOf(keySource, mode) })), total, page: shown };
}

export interface OwnerSummary { ownerId: string; email: string | null; role: Role | null; keyPolicy: KeyPolicy | null; deleted: boolean; clients: number; total: Totals }

/**
 * The admin, every manager (even with no documents), every user who owns a client or a client document
 * (e.g. a demoted manager), plus each user_id that has client documents in the period but no `users` row
 * (a deleted manager: `deleted`, no e-mail). Plain users are not listed and not in the total. `clients`
 * counts the owner's clients that are not deleted.
 */
export function adminOverview(db: Db, period: Period): { owners: OwnerSummary[]; total: Totals } {
  const rows = buckets(db, periodWhere(period));
  /* A demoted manager keeps their clients and history (they come back with the role): any user who owns a
   * client row or a document with a client_id stays listed, with the role they have now. */
  const withClients = db.selectDistinct({ id: clients.ownerId }).from(clients).all().map((r) => r.id);
  const withClientDocs = db.selectDistinct({ id: documents.userId }).from(documents).where(sql`${documents.clientId} is not null`).all().map((r) => r.id);
  const people = db.select().from(users).where(or(inArray(users.role, ["admin", "manager"]), inArray(users.userId, [...withClients, ...withClientDocs]))).all();
  const known = new Set(db.select({ id: users.userId }).from(users).all().map((u) => u.id));
  const vanished = [...new Set(rows.filter((b) => b.clientId !== null && !known.has(b.userId)).map((b) => b.userId))];
  const liveClients = new Map(db.select({ ownerId: clients.ownerId, n: count() }).from(clients).where(sql`${clients.deletedAt} is null`).groupBy(clients.ownerId).all().map((r) => [r.ownerId, r.n]));
  const summary = (ownerId: string, u: { email: string | null; role: Role; keyPolicy: KeyPolicy | null } | null): OwnerSummary => ({
    ownerId, email: u?.email ?? null, role: u?.role ?? null, keyPolicy: u?.keyPolicy ?? null, deleted: u === null,
    clients: liveClients.get(ownerId) ?? 0, total: totalOf(rows.filter((b) => b.userId === ownerId)),
  });
  const rank = (o: OwnerSummary) => (o.deleted ? 2 : o.role === "admin" ? 0 : 1);
  const owners = [
    ...people.map((u) => summary(u.userId, { email: u.email, role: u.role as Role, keyPolicy: u.keyPolicy as KeyPolicy | null })),
    ...vanished.map((id) => summary(id, null)),
  ].sort((a, b) => rank(a) - rank(b) || (a.email ?? a.ownerId).localeCompare(b.email ?? b.ownerId));
  const listed = new Set(owners.map((o) => o.ownerId));
  return { owners, total: totalOf(rows.filter((b) => listed.has(b.userId))) };
}

/** Whether an id can own a report: a `users` row, or a deleted manager who left clients or client documents.
 * Anything else (a typo in the URL) is a missing page, not an empty "deleted manager" report. */
export function isReportOwner(db: Db, ownerId: string): boolean {
  return !!db.select({ id: users.userId }).from(users).where(eq(users.userId, ownerId)).get()
    || !!db.select({ id: clients.id }).from(clients).where(eq(clients.ownerId, ownerId)).limit(1).get()
    || !!db.select({ id: documents.id }).from(documents).where(and(eq(documents.userId, ownerId), sql`${documents.clientId} is not null`)).limit(1).get();
}

/** The first of this UTC month through today. */
export function defaultPeriod(now: Date): Period {
  const today = now.toISOString().slice(0, 10);
  return { from: `${today.slice(0, 7)}-01`, to: today };
}
