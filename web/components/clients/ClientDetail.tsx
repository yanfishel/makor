"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ClientReport } from "@/components/reports/ClientReport";
import { ClientDetailView } from "@/components/clients/ClientDetailView";
import { createKeyAction, removeKeyAction, revokeKeyAction, saveAction, setKeyAction, type Detail } from "@/components/clients/client-detail-state";
import { clientTabUrl, resolveClientTab, type ClientTab } from "@/components/clients/client-tabs";
import { useRouter } from "@/i18n/routing";
import { ApiError, api } from "@/lib/client-api";

const ERRORS = ["INVALID_NAME", "INVALID_NOTE", "KEY_LIMIT", "ANTHROPIC_KEY_INVALID", "ANTHROPIC_UNREACHABLE"];

export function ClientDetail({ id }: { id: string }) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const locale = useLocale();
  const router = useRouter();
  const tab = resolveClientTab(useSearchParams().get("tab"));
  const [client, setClient] = useState<Detail | null>(null);
  const [ownerLast4, setOwnerLast4] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyName, setKeyName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [keyFormOpen, setKeyFormOpen] = useState(false);
  const [anthropicFormOpen, setAnthropicFormOpen] = useState(false);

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

  /** One mutation with the shared busy/error handling; the edit dialog shows its own error (`report`). */
  async function run(action: () => Promise<void>, failure: string, report: (msg: string | null) => void = setError) {
    report(null); setBusy(true);
    try { await action(); }
    catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      report(code && ERRORS.includes(code) ? t(`errors.${code}`) : failure);
    } finally { setBusy(false); }
  }
  const current = () => client!;

  const save = () => run(async () => {
    const next = await saveAction(api, id, current(), name, note);
    setClient(next); setName(next.name); setNote(next.note ?? ""); setEditOpen(false); toast.success(t("saved"));
  }, t("saveFailed"), setEditError);
  /** Opening starts from the saved values; closing drops the edits and the dialog's error. */
  const openEdit = (open: boolean) => {
    const c = current();
    setName(c.name); setNote(c.note ?? ""); setEditError(null); setEditOpen(open);
  };
  const setKey = () => run(async () => { setClient(await setKeyAction(api, id, current(), keyInput)); setKeyInput(""); setAnthropicFormOpen(false); toast.success(t("saved")); }, t("keyFailed"));
  const removeKey = () => run(async () => { setClient(await removeKeyAction(api, id, current())); toast.success(t("saved")); }, t("keyFailed"));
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

  if (failed) return <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>;
  if (!client) return <div className="space-y-2"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>;
  /** The tab lives in the address, replaced rather than pushed: switching tabs is not a page to go back to. The History
   * API, not `router.replace`: Next syncs `useSearchParams` from it with no server request, so a switch never re-renders
   * the page on the server — a render that redirected (an expired session) would take the shown-once token with it. */
  const onTab = (next: ClientTab) => window.history.replaceState(null, "", clientTabUrl(window.location.pathname, next));
  return (
    <ClientDetailView
      client={client} ownerLast4={ownerLast4} report={<ClientReport clientId={id} locale={locale} />} tab={tab} onTab={onTab}
      name={name} note={note} keyInput={keyInput} keyName={keyName} fresh={fresh} error={error} editError={editError} busy={busy}
      editOpen={editOpen} keyFormOpen={keyFormOpen} anthropicFormOpen={anthropicFormOpen}
      onEditOpen={openEdit} onKeyFormOpen={(o) => { setKeyFormOpen(o); if (!o) setKeyName(""); }} onAnthropicFormOpen={(o) => { setAnthropicFormOpen(o); if (!o) setKeyInput(""); }}
      onName={setName} onNote={setNote} onKeyInput={setKeyInput} onKeyName={setKeyName}
      onSave={() => void save()} onSetKey={() => void setKey()} onRemoveKey={() => void removeKey()} onCreateKey={() => void createKey()}
      onRevoke={(keyId) => void revoke(keyId)} onDelete={() => void remove()}
    />
  );
}
