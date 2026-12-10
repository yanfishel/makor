"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { ClientDetailView } from "@/components/clients/ClientDetailView";
import { createKeyAction, removeKeyAction, revokeKeyAction, saveAction, setKeyAction, type Detail } from "@/components/clients/client-detail-state";
import { useRouter } from "@/i18n/routing";
import { ApiError, api } from "@/lib/client-api";

const ERRORS = ["INVALID_NAME", "INVALID_NOTE", "KEY_LIMIT", "ANTHROPIC_KEY_INVALID", "ANTHROPIC_UNREACHABLE"];

export function ClientDetail({ id }: { id: string }) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const tr = useTranslations("reports");
  const locale = useLocale();
  const router = useRouter();
  const [client, setClient] = useState<Detail | null>(null);
  const [ownerLast4, setOwnerLast4] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyName, setKeyName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The one load. Every later change applies its own response (client-detail-state.ts): a refetch
  // could fail and replace the page — the shown-once token with it — or overwrite what is being typed.
  useEffect(() => {
    let live = true;
    api<Detail & { owner_key_last4: string | null }>(`/api/clients/${id}`).then(({ owner_key_last4, ...c }) => {
      if (!live) return;
      setClient(c); setOwnerLast4(owner_key_last4); setName(c.name); setNote(c.note ?? "");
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

  const save = () => run(async () => {
    const next = await saveAction(api, id, current(), name, note);
    setClient(next); setName(next.name); setNote(next.note ?? ""); toast.success(t("saved"));
  }, t("saveFailed"));
  const setKey = () => run(async () => { setClient(await setKeyAction(api, id, current(), keyInput)); setKeyInput(""); toast.success(t("saved")); }, t("keyFailed"));
  const removeKey = () => run(async () => { setClient(await removeKeyAction(api, id, current())); toast.success(t("saved")); }, t("keyFailed"));
  const createKey = () => run(async () => {
    const made = await createKeyAction(api, id, current(), keyName.trim());
    setClient(made.detail); setFresh(made.token); setKeyName("");
  }, tk("createFailed"));
  const revoke = (keyId: string) => run(async () => { setClient(await revokeKeyAction(api, id, current(), keyId)); }, tk("revokeFailed"));
  async function remove() {
    setError(null); setBusy(true);
    try { await api(`/api/clients/${id}`, { method: "DELETE" }); toast.success(t("deleted")); router.push("/app/clients"); }
    catch { setError(t("deleteFailed")); setBusy(false); }
  }

  if (failed) return <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>;
  if (!client) return <div className="space-y-2"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>;
  return (
    <ClientDetailView
      client={client} ownerLast4={ownerLast4}
      report={<Card size="sm"><CardHeader><CardTitle>{tr("clientReportTitle")}</CardTitle></CardHeader><CardContent><ReportPanel reportUrl="/api/reports" docsUrl="/api/reports/documents" locale={locale} perspective="self" only={id} /></CardContent></Card>} name={name} note={note} keyInput={keyInput} keyName={keyName} fresh={fresh} error={error} busy={busy}
      onName={setName} onNote={setNote} onKeyInput={setKeyInput} onKeyName={setKeyName}
      onSave={() => void save()} onSetKey={() => void setKey()} onRemoveKey={() => void removeKey()} onCreateKey={() => void createKey()}
      onRevoke={(keyId) => void revoke(keyId)} onDelete={() => void remove()}
    />
  );
}
