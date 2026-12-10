"use client";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LocalTime } from "@/components/LocalTime";
import { Tip } from "@/components/Tip";
import { PayerChip } from "@/components/clients/PayerChip";
import { Link } from "@/i18n/routing";
import { formatCost, formatTokens } from "@/lib/format";
import type { OwnerSummary, Payer, ReportRow, Totals } from "@/lib/reports";
import { cn } from "@/lib/utils";

/** `self` = the owner reading their own report; `other` = the admin reading someone else's (the owner's key is not "yours"). */
export type Perspective = "self" | "other";
export const OWN_KEY = "own";
const PAYERS: Payer[] = ["server", "owner", "client", "trial", "local"];

/** The money cell: the formatted sum (never the raw float), and how many successes carry no price, so a sum never reads as complete when it is not. */
export function CostCell({ totals }: { totals: Totals }) {
  const t = useTranslations("reports");
  return (
    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums" dir="ltr">
      {formatCost(totals.costUsd)}
      {totals.unpriced > 0 && <Tip text={t("unpricedHint")} dir="auto"><span className="ms-1 font-sans text-muted-foreground">{t("unpriced", { n: totals.unpriced })}</span></Tip>}
    </TableCell>
  );
}

/** A line's document count, with ok / failed / pending on hover. */
export function DocsCell({ totals }: { totals: Totals }) {
  const t = useTranslations("reports");
  return <TableCell className="tabular-nums"><Tip text={t("docsDetail", { ok: totals.ok, failed: totals.failed, pending: totals.pending })} dir="auto"><span>{totals.docs}</span></Tip></TableCell>;
}

function PayersCell({ totals, perspective }: { totals: Totals; perspective: Perspective }) {
  const present = [...PAYERS, "unknown" as const].filter((p) => (totals.byPayer[p]?.docs ?? 0) > 0);
  return (
    <TableCell>
      <div className="flex flex-wrap gap-1.5">
        {present.map((p) => (
          <span key={p} className="inline-flex items-center gap-1">
            <PayerChip payer={p} clientLast4={null} ownerLast4={null} perspective={perspective} />
            <span className="text-xs tabular-nums text-muted-foreground">{totals.byPayer[p]!.docs}</span>
          </span>
        ))}
        {present.length === 0 && <span className="text-muted-foreground">—</span>}
      </div>
    </TableCell>
  );
}

/** The figures shared by every report line: documents (ok / failed / pending on hover), tokens, cost, payer split. */
function TotalsCells({ totals, locale, perspective }: { totals: Totals; locale: string; perspective: Perspective }) {
  return (
    <>
      <DocsCell totals={totals} />
      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">{formatTokens(totals.tokensIn, totals.tokensOut, locale, totals.tokensCached)}</TableCell>
      <CostCell totals={totals} />
      <PayersCell totals={totals} perspective={perspective} />
    </>
  );
}

const Head = ({ labels }: { labels: string[] }) => <TableHeader><TableRow>{labels.map((h, i) => <TableHead key={i}>{h}</TableHead>)}</TableRow></TableHeader>;

/**
 * Own documents and each client, then the total. `linkClients` links a client's name to its page (the owner's
 * view); `onSelect` adds a Documents button per row (the key is "own" or the client id) for the inline list.
 */
export function ReportTable({ rows, total, locale, perspective, linkClients = false, selected = null, onSelect }: {
  rows: ReportRow[]; total?: Totals; locale: string; perspective: Perspective; linkClients?: boolean; selected?: string | null; onSelect?: (key: string) => void;
}) {
  const t = useTranslations("reports");
  const clientRows = rows.filter((r) => r.clientId !== null);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto border-t border-foreground">
        <Table>
          <Head labels={[t("colName"), t("colDocs"), t("colTokens"), t("colCost"), t("colPayers"), t("colLast"), ""]} />
          <TableBody>
            {rows.map((r) => {
              const key = r.clientId ?? OWN_KEY;
              return (
                <TableRow key={key} data-state={selected === key ? "selected" : undefined}>
                  <TableCell>
                    {r.clientId === null ? <span className="font-medium">{t("own")}</span>
                      : linkClients && !r.deleted ? <Link href={`/app/clients/${r.clientId}`} className="font-medium underline-offset-4 hover:underline">{r.name}</Link>
                      : <span className="font-medium">{r.name}</span>}
                    {r.deleted && <Badge variant="outline" className="ms-2 rounded-sm text-muted-foreground">{t("deletedClient")}</Badge>}
                  </TableCell>
                  <TotalsCells totals={r.totals} locale={locale} perspective={perspective} />
                  <TableCell className="whitespace-nowrap">{r.lastDocumentAt ? <LocalTime iso={r.lastDocumentAt} locale={locale} /> : "—"}</TableCell>
                  <TableCell className="text-end">
                    {onSelect && <Button type="button" variant={selected === key ? "secondary" : "ghost"} size="sm" disabled={r.totals.docs === 0} onClick={() => onSelect(key)}>{t("documents")}</Button>}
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
      {clientRows.length === 0 && rows.length <= 1 && <p className="text-sm text-muted-foreground">{t("noClients")}</p>}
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
        <Head labels={[t("colOwner"), t("colRole"), t("colClients"), t("colDocs"), t("colTokens"), t("colCost"), t("colPayers")]} />
        <TableBody>
          {owners.map((o) => (
            <TableRow key={o.ownerId}>
              <TableCell>
                <Link href={`/app/reports/${encodeURIComponent(o.ownerId)}`} className={cn("font-medium underline-offset-4 hover:underline")}>
                  {o.deleted ? t("deletedManager") : <span dir="ltr">{o.email ?? o.ownerId}</span>}
                </Link>
                {(o.deleted || o.email) && <div className="font-mono text-xs text-muted-foreground"><bdi>{o.ownerId}</bdi></div>}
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
