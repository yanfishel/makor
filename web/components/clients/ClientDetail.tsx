"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { Range } from "@/components/DateRangeField";
import { ClientReport } from "@/components/reports/ClientReport";
import { PeriodField } from "@/components/reports/PeriodField";
import { ReportDocuments } from "@/components/reports/ReportDocuments";
import { periodQuery, periodSearch, rangeFromSearch } from "@/components/reports/period";
import { PageHeader } from "@/components/PageHeader";
import { useNameCrumb } from "@/components/app/crumb";
import { ClientDetailView } from "@/components/clients/ClientDetailView";
import { createKeyAction, revokeKeyAction, type Detail } from "@/components/clients/client-detail-state";
import { clientTabUrl, resolveClientTab, type ClientTab } from "@/components/clients/client-tabs";
import { useRouter } from "@/i18n/routing";
import { ApiError, api } from "@/lib/client-api";

const ERRORS = ["KEY_LIMIT"];

export function ClientDetail({ id }: { id: string }) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const locale = useLocale();
  const router = useRouter();
  const search = useSearchParams();
  const tab = resolveClientTab(search.get("tab"));
  // The period opens on the one the address names (a report's Documents link carries it), else this month.
  const [range, setRangeState] = useState<Range>(() => rangeFromSearch(new URLSearchParams(search.toString())));
  /** A new period is written into the address too (replaced, beside the tab), so a reload or a shared link keeps it. */
  const setRange = (r: Range) => { setRangeState(r); window.history.replaceState(null, "", `${window.location.pathname}${periodSearch(window.location.search, r)}`); };
  const query = periodQuery(range);
  const [client, setClient] = useState<Detail | null>(null);
  const [ownerLast4, setOwnerLast4] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyFormOpen, setKeyFormOpen] = useState(false);
  useNameCrumb(client?.name);

  // The one load. Every later change applies its own response (client-detail-state.ts): a refetch could fail and
  // replace the page — the shown-once token with it.
  useEffect(() => {
    let live = true;
    api<Detail & { owner_key_last4: string | null }>(`/api/clients/${id}`).then(({ owner_key_last4, ...c }) => {
      if (!live) return;
      setClient(c); setOwnerLast4(owner_key_last4);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id]);

  /** One mutation with the shared busy/error handling. */
  async function run(action: () => Promise<void>, failure: string) {
    setError(null); setBusy(true);
    try { await action(); }
    catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError(code && ERRORS.includes(code) ? t(`errors.${code}`) : failure);
    } finally { setBusy(false); }
  }
  const current = () => client!;
  const createKey = () => run(async () => {
    const made = await createKeyAction(api, id, current(), keyName.trim());
    setClient(made.detail); setFresh(made.token); setKeyName(""); setKeyFormOpen(false);
  }, tk("createFailed"));
  const revoke = (keyId: string) => run(async () => { setClient(await revokeKeyAction(api, id, current(), keyId)); }, tk("revokeFailed"));
  async function remove() {
    setError(null); setBusy(true);
    try { await api(`/api/clients/${id}`, { method: "DELETE" }); toast.success(t("deleted")); router.push("/app/clients"); }
    catch { setError(t("deleteFailed")); setBusy(false); }
  }

  // Loading or failed, the page still has its heading: the generic title until the client names it.
  if (failed) return <div className="space-y-6"><PageHeader title={t("detailTitle")} /><Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert></div>;
  if (!client) return <div className="space-y-6"><PageHeader title={t("detailTitle")} /><div className="space-y-2"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div></div>;
  /** The tab lives in the address beside the period, replaced rather than pushed: switching tabs is not a page to go
   * back to. The History API, not `router.replace`: Next syncs `useSearchParams` from it with no server request, so a
   * switch never re-renders the page on the server — a render that redirected (an expired session) would take the
   * shown-once token with it. */
  const onTab = (next: ClientTab) => window.history.replaceState(null, "", clientTabUrl(window.location.pathname, window.location.search, next));
  return (
    <ClientDetailView
      client={client} ownerLast4={ownerLast4} tab={tab} onTab={onTab}
      period={<PeriodField range={range} onChange={setRange} locale={locale} />}
      report={<ClientReport clientId={id} query={query} locale={locale} />}
      documents={<ReportDocuments url="/api/reports/documents" client={id} query={query} locale={locale} perspective="self" />}
      keyName={keyName} fresh={fresh} error={error} busy={busy} keyFormOpen={keyFormOpen}
      onKeyFormOpen={(o) => { setKeyFormOpen(o); if (!o) setKeyName(""); }} onKeyName={setKeyName}
      onCreateKey={() => void createKey()} onRevoke={(keyId) => void revoke(keyId)} onDelete={() => void remove()}
    />
  );
}
