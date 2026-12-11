"use client";
import { Fragment, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LocalTime } from "@/components/LocalTime";
import { Tip } from "@/components/Tip";
import { PayerChip } from "@/components/clients/PayerChip";
import { Link } from "@/i18n/routing";
import { formatCost } from "@/lib/format";
import type { OwnerSummary, Payer, ReportRow, Totals } from "@/lib/reports";
import { cn } from "@/lib/utils";

/** `self` = the owner reading their own report; `other` = the admin reading someone else's (the owner's key is not "yours"). */
export type Perspective = "self" | "other";
export const OWN_KEY = "own";
const PAYERS: Payer[] = ["server", "owner", "client", "trial", "local"];

/** A figure in an LTR island: `lang="en"` beside `dir="ltr"`, because Lightning CSS gates logical properties by :lang(). */
const Ltr = ({ className, children }: { className?: string; children: ReactNode }) => <span dir="ltr" lang="en" className={className}>{children}</span>;

/** In / out / cached, in the page's direction: each number is its own LTR run (`<bdi lang="en">`) and the separators
 * stay in the flow, so in Hebrew the first number sits under the first header word, as the header reads right to left. */
export function TokenRun({ parts, locale }: { parts: number[]; locale: string }) {
  const n = new Intl.NumberFormat(locale);
  return <>{parts.map((v, i) => <Fragment key={i}>{i > 0 && " / "}<bdi lang="en">{n.format(v)}</bdi></Fragment>)}</>;
}

export function TokensTriple({ tokensIn, tokensOut, tokensCached, locale }: { tokensIn: number; tokensOut: number; tokensCached: number; locale: string }) {
  return <TokenRun parts={[tokensIn, tokensOut, tokensCached]} locale={locale} />;
}

/** The money cell: the formatted sum (never the raw float), and how many successes carry no price, so a sum never
 * reads as complete when it is not. The hint is prose in the page's language, so only the figure is an LTR island,
 * and the two are spaced by the flex gap, which needs no side. */
function CostCell({ totals }: { totals: Totals }) {
  const t = useTranslations("reports");
  return (
    <TableCell className="whitespace-nowrap">
      <span className="inline-flex items-baseline gap-1 text-xs">
        <Ltr className="font-mono tabular-nums">{formatCost(totals.costUsd)}</Ltr>
        {totals.unpriced > 0 && <Tip text={t("unpricedHint")} dir="auto"><span className="text-muted-foreground">{t("unpriced", { n: totals.unpriced })}</span></Tip>}
      </span>
    </TableCell>
  );
}

/** The Cost header, with a note that the figure is every payer's together (the split is in "Paid by"). */
function CostHead() {
  const t = useTranslations("reports");
  return <Tip text={t("costHint")} dir="auto"><span className="cursor-help underline decoration-dotted underline-offset-4">{t("colCost")}</span></Tip>;
}

/** A line's document count, with ok / failed / pending on hover. */
function DocsCell({ totals }: { totals: Totals }) {
  const t = useTranslations("reports");
  return <TableCell className="tabular-nums"><Tip text={t("docsDetail", { ok: totals.ok, failed: totals.failed, pending: totals.pending })} dir="auto"><span>{totals.docs}</span></Tip></TableCell>;
}

/** Each payer present in `totals`: its chip, its document count and its cost; a dash when there is none. */
export function PayerSplit({ totals, perspective }: { totals: Totals; perspective: Perspective }) {
  const present = [...PAYERS, "unknown" as const].filter((p) => (totals.byPayer[p]?.docs ?? 0) > 0);
  return (
    <div className="flex flex-wrap gap-1.5">
      {present.map((p) => (
        <span key={p} className="inline-flex items-center gap-1">
          <PayerChip payer={p} clientLast4={null} ownerLast4={null} perspective={perspective} />
          <span className="inline-flex items-baseline gap-1 text-xs tabular-nums text-muted-foreground">
            {totals.byPayer[p]!.docs}<span aria-hidden>·</span><Ltr className="font-mono">{formatCost(totals.byPayer[p]!.costUsd)}</Ltr>
          </span>
        </span>
      ))}
      {present.length === 0 && <span className="text-muted-foreground">—</span>}
    </div>
  );
}

const PayersCell = ({ totals, perspective }: { totals: Totals; perspective: Perspective }) => <TableCell><PayerSplit totals={totals} perspective={perspective} /></TableCell>;

/** The figures shared by every report line: documents (ok / failed / pending on hover), tokens, cost, payer split (each payer's count and cost). */
function TotalsCells({ totals, locale, perspective }: { totals: Totals; locale: string; perspective: Perspective }) {
  return (
    <>
      <DocsCell totals={totals} />
      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground"><TokensTriple tokensIn={totals.tokensIn} tokensOut={totals.tokensOut} tokensCached={totals.tokensCached} locale={locale} /></TableCell>
      <CostCell totals={totals} />
      <PayersCell totals={totals} perspective={perspective} />
    </>
  );
}

/** A row's Documents: a link to the row's page when it has one, else a button for the caller's list; a row without
 * documents gets a disabled button, never a link to an empty page. */
function DocumentsAction({ row, href, active, onSelect }: { row: ReportRow; href: string | null; active: boolean; onSelect?: () => void }) {
  const t = useTranslations("reports");
  if (href) return <Button asChild variant="ghost" size="sm"><Link href={href}>{t("documents")}</Link></Button>;
  if (!onSelect) return null;
  return <Button type="button" variant={active ? "secondary" : "ghost"} size="sm" disabled={row.totals.docs === 0} onClick={onSelect}>{t("documents")}</Button>;
}

const Head = ({ labels }: { labels: ReactNode[] }) => <TableHeader><TableRow>{labels.map((h, i) => <TableHead key={i}>{h}</TableHead>)}</TableRow></TableHeader>;

/**
 * Own documents and each client, then the total. `linkClients` links a client's name to its page (the owner's
 * view). Each row's Documents opens its documents: a link where `documentsHref` gives the row a page (the owner's own
 * documents page, a live client's documents tab), else a button calling `onSelect` with "own" or the client id.
 * "No clients yet" belongs to the whole table (with its total), never to a client's own line; the clients page
 * (`linkClients`) already says it in its own empty state, so the note is off there.
 */
export function ReportTable({ rows, total, locale, perspective, linkClients = false, noClientsNote = !linkClients, selected = null, onSelect, documentsHref }: {
  rows: ReportRow[]; total?: Totals; locale: string; perspective: Perspective; linkClients?: boolean; noClientsNote?: boolean; selected?: string | null;
  onSelect?: (key: string) => void; documentsHref?: (row: ReportRow) => string | null;
}) {
  const t = useTranslations("reports");
  const clientRows = rows.filter((r) => r.clientId !== null);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto border-t border-foreground">
        <Table>
          <Head labels={[t("colName"), t("colDocs"), t("colTokens"), <CostHead key="cost" />, t("colPayers"), t("colLast"), ""]} />
          <TableBody>
            {rows.map((r) => {
              const key = r.clientId ?? OWN_KEY;
              return (
                <TableRow key={key} data-state={selected === key ? "selected" : undefined}>
                  <TableCell>
                    {r.clientId === null ? <span className="font-medium">{t("own")}</span>
                      : linkClients && !r.deleted ? <Link href={`/app/clients/${r.clientId}`} dir="auto" className="font-medium underline-offset-4 hover:underline">{r.name}</Link>
                      : <span dir="auto" className="font-medium">{r.name}</span>}
                    {r.deleted && <Badge variant="outline" className="ms-2 rounded-sm text-muted-foreground">{t("deletedClient")}</Badge>}
                  </TableCell>
                  <TotalsCells totals={r.totals} locale={locale} perspective={perspective} />
                  <TableCell className="whitespace-nowrap">{r.lastDocumentAt ? <LocalTime iso={r.lastDocumentAt} locale={locale} /> : "—"}</TableCell>
                  <TableCell className="text-end">
                    <DocumentsAction row={r} href={r.totals.docs > 0 ? documentsHref?.(r) ?? null : null} active={selected === key} onSelect={onSelect && (() => onSelect(key))} />
                  </TableCell>
                </TableRow>
              );
            })}
            {total && (
              <TableRow className="border-t border-foreground font-medium">
                <TableCell>{t("total")}</TableCell>
                <TotalsCells totals={total} locale={locale} perspective={perspective} />
                <TableCell /><TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {noClientsNote && total && clientRows.length === 0 && <p className="text-sm text-muted-foreground">{t("noClients")}</p>}
    </div>
  );
}

/** The admin's overview: one line per owner (admin, managers, a deleted manager's group), each linked to their report. */
export function OwnersTable({ owners, total, locale }: { owners: OwnerSummary[]; total: Totals; locale: string }) {
  const t = useTranslations("reports");
  const tr = useTranslations("users.role");
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <Head labels={[t("colOwner"), t("colRole"), t("colClients"), t("colDocs"), t("colTokens"), <CostHead key="cost" />, t("colPayers")]} />
        <TableBody>
          {owners.map((o) => (
            <TableRow key={o.ownerId}>
              <TableCell>
                <Link href={`/app/reports/${encodeURIComponent(o.ownerId)}`} className={cn("font-medium underline-offset-4 hover:underline")}>
                  {o.deleted ? t("deletedManager") : <Ltr>{o.email ?? o.ownerId}</Ltr>}
                </Link>
                {/* A deleted manager's former id stays in the link target only (spec: the label is the client names and dates). */}
                {!o.deleted && o.email && <div className="font-mono text-xs text-muted-foreground"><bdi>{o.ownerId}</bdi></div>}
              </TableCell>
              <TableCell>{o.role ? <Badge variant="outline" className="rounded-sm">{tr(o.role)}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell className="tabular-nums">{o.clients}</TableCell>
              <TotalsCells totals={o.total} locale={locale} perspective="other" />
            </TableRow>
          ))}
          <TableRow className="border-t border-foreground font-medium">
            <TableCell>{t("total")}</TableCell><TableCell /><TableCell />
            <TotalsCells totals={total} locale={locale} perspective="other" />
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}
