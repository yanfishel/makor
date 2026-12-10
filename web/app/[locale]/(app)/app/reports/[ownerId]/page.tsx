import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { NOINDEX } from "@/lib/seo";
import { getUser } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX;

/**
 * One owner's report, read-only (the admin only). The id may be a manager whose account is gone: their clients'
 * documents keep their history, so the page opens without a `users` row and is labelled as deleted.
 */
export default async function OwnerReportPage({ params }: { params: Promise<{ locale: string; ownerId: string }> }) {
  const { locale, ownerId: raw } = await params;
  const ownerId = decodeURIComponent(raw);
  const user = await currentUser();
  if (user.role !== "admin") notFound();
  const t = await getTranslations("reports");
  const owner = getUser(getDb(), ownerId);
  const base = `/api/admin/reports/${encodeURIComponent(ownerId)}`;
  return (
    <div className="space-y-6">
      <PageHeader title={t("ownerTitle")} description={`${owner ? owner.email ?? ownerId : t("deletedManager")} — ${t("ownerIntro")}`} />
      <ReportPanel reportUrl={base} docsUrl={`${base}/documents`} locale={locale} perspective={ownerId === user.userId ? "self" : "other"} />
    </div>
  );
}
