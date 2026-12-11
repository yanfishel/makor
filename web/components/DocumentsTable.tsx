"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DocTypeChip } from "@/components/DocTypeChip";
import { LocalTime } from "@/components/LocalTime";
import { StatusBadge } from "@/components/StatusBadge";
import { Tip } from "@/components/Tip";
import { Badge } from "@/components/ui/badge";
import type { DocumentMeta, OwnerDocumentMeta } from "@/lib/documents";
import { engineChipClass, sourceChipClass } from "@/lib/chip-tone";
import { formatCost, formatMs, formatTokens, statusLabel } from "@/lib/format";
import { summaryTip, type Translate } from "@/lib/registries/section";
import { cn } from "@/lib/utils";

/** A translated label for an enumerated value, the raw value when the vocabulary has grown past the messages. */
function useLabel(ns: "verdicts" | "statuses" | "engines" | "sources") {
  const t = useTranslations(`labels.${ns}`);
  return (value: string) => (t.has(value) ? t(value) : value);
}

/**
 * One row per document; a row with a stored result opens it (the whole row is the target, no link). With `clients`
 * (an admin's or manager's list) a column names each row's client, and a client's row never opens: its result stays
 * with the client, read only through its own key. The source rides in the date cell, the latency in the tokens' tip.
 */
export function DocumentsTable({ rows, locale, clients = false }: { rows: (DocumentMeta | OwnerDocumentMeta)[]; locale: string; clients?: boolean }) {
  const t = useTranslations("dashboard");
  const td = useTranslations("documents");
  const tr = useTranslations("reports");
  const tc = useTranslations("registries.check") as unknown as Translate;
  const ts = useTranslations("registries.sources") as unknown as Translate;
  const verdict = useLabel("verdicts");
  const status = useLabel("statuses");
  const engine = useLabel("engines");
  const source = useLabel("sources");
  const router = useRouter();
  const registriesCell = (r: DocumentMeta) => {
    if (!r.registries) return null;
    if ("error" in r.registries) return <StatusBadge value={tc("pillFailed")} tone="warning" className="font-sans" />;
    // Nothing was looked up (no number, account or full name): no dash, which would read as a clean check.
    if (r.registries.checked && r.registries.checked.length === 0) return null;
    const tip = summaryTip(r.registries, tc, ts, r.hasResult);
    if (r.registries.alerts.length) return <Tip text={tip} dir="auto"><StatusBadge value={tc("pill")} tone="destructive" className="font-sans" /></Tip>;
    // Info only (an active company, a lapsed restriction): found, so a pill — but a neutral one.
    if (r.registries.infos.length) return <Tip text={tip} dir="auto"><StatusBadge value={tc("levels.info")} tone="neutral" className="font-sans" /></Tip>;
    return <span className="text-muted-foreground">—</span>;
  };
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader><TableRow>{[t("colDate"), ...(clients ? [td("colClient")] : []), t("colType"), t("colVerdict"), t("colRegistries"), t("colStatus"), t("colBackend"), t("colTokens"), t("colCost")].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => {
            const s = statusLabel(r);
            const client = "clientId" in r && r.clientId ? r : null;
            const href = r.hasResult && !client ? `/app/documents/${r.id}` : null;
            const open = () => { if (href) router.push(href); };
            return (
              <TableRow key={r.id} data-href={href ?? undefined} className={cn(href && "cursor-pointer")} tabIndex={href ? 0 : undefined}
                onClick={open} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}>
                <TableCell className="whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <LocalTime iso={r.createdAt} locale={locale} className={cn(href && "text-highlight")} />
                    <StatusBadge value={source(r.source)} tone="neutral" className={cn("px-1 py-0 font-sans text-[10px]", sourceChipClass(r.source))} />
                  </span>
                </TableCell>
                {clients && (
                  <TableCell className="whitespace-nowrap">
                    {/* A table cell ignores max-width, so the name itself is capped: a long one truncates, the badge stays whole. */}
                    {client
                      ? <Tip text={td("resultWithClient")} dir="auto"><span className="inline-flex items-center gap-1.5"><span dir="auto" className="inline-block max-w-40 truncate align-bottom">{client.clientName}</span>{client.clientDeleted && <Badge variant="outline" className="shrink-0 rounded-sm text-muted-foreground">{tr("deletedClient")}</Badge>}</span></Tip>
                      : <span className="text-muted-foreground">{td("ownClient")}</span>}
                  </TableCell>
                )}
                <TableCell><DocTypeChip type={r.docType} /></TableCell>
                <TableCell>{r.verdict ? <StatusBadge value={verdict(r.verdict)} tone={r.verdict} className="font-sans" /> : "—"}</TableCell>
                <TableCell>{registriesCell(r)}</TableCell>
                <TableCell><Tip text={s === "failed" ? r.errorCode ?? String(r.status) : null} mono><StatusBadge value={status(s)} tone={s} className="font-sans" /></Tip></TableCell>
                <TableCell>{r.backend ? <Tip text={r.model} mono><StatusBadge value={engine(r.backend)} tone="neutral" className={cn("font-sans", engineChipClass(r.backend))} /></Tip> : "—"}</TableCell>
                {/* The latency rides under the tokens as a second line: visible on touch and to a keyboard, at no column's cost. */}
                <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                  <span dir="ltr" lang="en" className="block">{formatTokens(r.tokensIn, r.tokensOut, locale)}</span>
                  {r.latencyMs ? <span dir="ltr" lang="en" className="block text-[10px] opacity-80">{formatMs(r.latencyMs)}</span> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground" dir="ltr" lang="en">{formatCost(r.costUsd)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
