import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { BarList, OTHERS_KEY, capRows } from "@/components/BarList";
import { DocumentsTable } from "@/components/DocumentsTable";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { StatTiles } from "@/components/StatTiles";
import { ExtractCta } from "@/components/app/ExtractCta";
import { Link } from "@/i18n/routing";
import { getConfig } from "@/lib/config";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { docIcon } from "@/lib/doc-icons";
import { docFamily, familyBarClass } from "@/lib/doc-types";
import { DOCUMENTS_PATH } from "@/lib/document-filters";
import { dashboardStats, ownScope, listDocuments, listOwnerDocuments, pendingWindowMs, trialUsed } from "@/lib/documents";
import { isOwnerRole } from "@/lib/users";
import { cn } from "@/lib/utils";
import { formatCost, formatMs } from "@/lib/format";
import { chooseKey, ownKeyInput } from "@/lib/mode";
import { modeSummary } from "@/lib/mode-summary";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** The dashboard shows the newest RECENT_LIMIT documents; the full, filterable list is /app/documents. */
const RECENT_LIMIT = 10;
/** The by-client card names this many rows (own documents counting as one), then sums the rest as "Other clients" (`capRows`). */
const BY_CLIENT_ROWS = 5;

export default async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations("dashboard");
  const tl = await getTranslations("labels");
  const ta = await getTranslations("app");
  const tr = await getTranslations("reports");
  const label = (ns: "docTypes" | "verdicts", key: string) => (tl.has(`${ns}.${key}`) ? tl(`${ns}.${key}`) : key);
  const cfg = getConfig();
  const user = await currentUser();
  const { userId } = user;
  const db = getDb();
  // An admin's or manager's dashboard counts and lists their clients' documents too, as the documents page does.
  const owner = isOwnerRole(user.role);
  const stats = dashboardStats(db, owner ? { userId, clientId: "*" } : ownScope(userId));
  const { items } = owner ? listOwnerDocuments(db, userId, { limit: RECENT_LIMIT }) : listDocuments(db, ownScope(userId), { limit: RECENT_LIMIT });
  const settings = getSettings(db, userId);
  const used = trialUsed(db, userId, new Date(), pendingWindowMs(cfg.engineTimeoutMs));
  const choice = chooseKey(ownKeyInput({ authMode: cfg.authMode, user, ownerHasKey: Boolean(settings.anthropicKeyEnc), trialUsed: used, trialDocs: cfg.trialDocs }));
  const mode = modeSummary({ choice, trialDocs: cfg.trialDocs, trialUsed: used });
  // An unlimited account has no limit or key to be told about, so its tile shows the average cost instead.
  const modeTile = mode.kind === "local" ? { label: t("mode"), value: t("localMode"), hint: t("localHint"), text: true }
    : mode.kind === "byok" ? { label: t("mode"), value: t("byokActive"), hint: t("byokHint"), text: true }
    : mode.kind === "unlimited" ? { label: t("avgCost30"), value: formatCost(stats.avgCostUsd.last30Days), hint: stats.avgCostUsd.total == null ? undefined : t("avgCostAllTime", { avg: formatCost(stats.avgCostUsd.total) }) }
    : mode.kind === "keyRequired" ? { label: t("mode"), value: t("keyRequired"), hint: t("keyRequiredHint"), text: true }
    : { label: t("trialLeft"), value: String(mode.left), hint: t("ofN", { n: mode.total }) };
  const cta = <ExtractCta label={t("extractCta")} short={ta("extract")} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} actions={cta} />
      <StatTiles tiles={[
        { label: t("total"), value: String(stats.total) },
        { label: t("last30"), value: String(stats.last30Days) },
        modeTile,
        { label: t("medianLatency"), value: formatMs(stats.medianLatencyMs) },
        { label: t("cost30"), value: formatCost(stats.costUsd.last30Days, 2), hint: stats.costUsd.total == null ? undefined : t("costTotal", { total: formatCost(stats.costUsd.total, 2) }) },
      ]} />
      <div className={cn("grid gap-8 md:grid-cols-2", owner && "lg:grid-cols-3")}>
        <section className="space-y-3"><h2 className="text-sm font-medium">{t("byType")}</h2><BarList rows={stats.byType} icon={docIcon} label={(k) => label("docTypes", k)} barClass={(k) => familyBarClass(docFamily(k))} /></section>
        <section className="space-y-3"><h2 className="text-sm font-medium">{t("byVerdict")}</h2><BarList rows={stats.byVerdict} byTone label={(k) => label("verdicts", k)} /></section>
        {owner && (
          <section className="space-y-3"><h2 className="text-sm font-medium">{t("byClient")}</h2>
            <BarList rows={capRows(stats.byClient, BY_CLIENT_ROWS)} label={(k) => {
              if (k === OTHERS_KEY) return t("otherClients");
              const c = stats.byClient.find((r) => r.key === k);
              if (k === "own") return tr("own");
              const name = c?.name ?? k;
              return c?.deleted ? `${name} (${tr("deletedClient")})` : name;
            }} /></section>
        )}
      </div>
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-sm font-medium">{t("recent")}</h2>
          <Link href={DOCUMENTS_PATH} className="inline-flex items-center gap-1 text-sm text-highlight hover:underline">{t("allDocuments")}<ArrowRight className="size-3.5 rtl:rotate-180" /></Link>
        </div>
        {items.length === 0
          ? <EmptyState title={t("empty")} action={cta} />
          : <DocumentsTable rows={items} locale={locale} clients={owner} />}
      </section>
    </div>
  );
}
