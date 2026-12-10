"use client";
import { BarChart3, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { EmptyState } from "@/components/EmptyState";
import { PayerChip, type Payer } from "@/components/clients/PayerChip";
import { Link, useRouter } from "@/i18n/routing";
import { ApiError, api, jsonBody } from "@/lib/client-api";
import type { ClientMeta } from "@/lib/clients";

/** A client as `GET /api/clients` lists it. */
export type ClientListItem = ClientMeta & { payer: Payer; activeKeys: number };

/** The list itself, pure: the panel around it owns the fetch. It manages clients; the figures are the report's, below it. */
export function ClientsTable({ clients, ownerLast4 }: { clients: ClientListItem[]; ownerLast4: string | null }) {
  const t = useTranslations("clients");
  if (clients.length === 0) return <EmptyState title={t("empty")} text={t("emptyText")} silhouette="other" />;
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader><TableRow>{[t("colName"), t("colPayer"), t("colKeys"), t("colCreated")].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {clients.map((c) => (
            <TableRow key={c.id}>
              <TableCell><Link href={`/app/clients/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.name}</Link>{c.note && <div className="max-w-xs truncate text-xs text-muted-foreground">{c.note}</div>}</TableCell>
              <TableCell><PayerChip payer={c.payer} clientLast4={c.keyLast4} ownerLast4={ownerLast4} /></TableCell>
              <TableCell className="tabular-nums">{c.activeKeys}</TableCell>
              <TableCell><span dir="ltr" lang="en">{c.createdAt.slice(0, 10)}</span></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * The owner's full report under the list: own documents, every client (a deleted one too while it has documents in
 * the period, so the lines add up to the total), the total, tokens, cost and the payer split, each client linked to
 * its page. The same table the admin reads about this owner on /app/reports/:ownerId.
 */
export function ClientsReport({ locale }: { locale: string }) {
  const t = useTranslations("clients");
  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-medium"><BarChart3 className="size-4 text-highlight" aria-hidden />{t("reportTitle")}</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">{t("reportIntro")}</p>
      </div>
      <ReportPanel reportUrl="/api/reports" docsUrl="/api/reports/documents" locale={locale} perspective="self" linkClients />
    </section>
  );
}

const ERRORS = ["INVALID_NAME", "INVALID_NOTE"];

export function ClientsPanel() {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const router = useRouter();
  const locale = useLocale();
  const [data, setData] = useState<{ clients: ClientListItem[]; owner_key_last4: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await api("/api/clients")); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create() {
    setError(null); setBusy(true);
    try {
      const made = await api<ClientMeta>("/api/clients", jsonBody("POST", { name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) }));
      router.push(`/app/clients/${made.id}`);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError(code && ERRORS.includes(code) ? t(`errors.${code}`) : t("createFailed"));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <div className="flex justify-end">
          <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setError(null); setBusy(false); } }}>
            <DialogTrigger asChild><Button><Plus />{t("new")}</Button></DialogTrigger>
            <DialogContent>
              <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-4">
                <DialogHeader><DialogTitle>{t("new")}</DialogTitle><DialogDescription>{t("newText")}</DialogDescription></DialogHeader>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} aria-label={t("namePlaceholder")} maxLength={64} autoFocus />
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} aria-label={t("notePlaceholder")} maxLength={500} />
                {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>{ta("cancel")}</Button>
                  <Button type="submit" disabled={!name.trim() || busy}>{t("create")}</Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
          : data === null ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          : <ClientsTable clients={data.clients} ownerLast4={data.owner_key_last4} />}
      </div>
      <ClientsReport locale={locale} />
    </div>
  );
}
