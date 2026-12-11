// flag-icons' classes (`fi fi-us`) for the flags before currency codes; each SVG loads only when shown.
import "flag-icons/css/flag-icons.min.css";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/PageHeader";
import { RatesView, type RatesViewSource } from "@/components/rates/RatesView";
import { currentUser } from "@/lib/current-user";
import { getRates, getRatesDb, listRateSources } from "@/lib/rates/db";
import { toApiSource } from "@/lib/rates/view";

export const dynamic = "force-dynamic";

/** The rate sources as /api/v1/rates serves them, one tab each. Reference information only. */
export default async function RatesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations("rates");
  const user = await currentUser();
  const db = getRatesDb();
  const now = new Date();
  const sources: RatesViewSource[] = listRateSources(db).map((s) => ({ ...toApiSource(s, now), count: s.rowCount, rates: s.fetchedAt ? getRates(db, s.id) : [] }));
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} />
      <RatesView sources={sources} locale={locale} isAdmin={user.role === "admin"} />
    </div>
  );
}
