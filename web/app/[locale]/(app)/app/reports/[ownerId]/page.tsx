import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { NameCrumb } from "@/components/app/crumb";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { NOINDEX } from "@/lib/seo";
import { isReportOwner } from "@/lib/reports";
import { getUser } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX;

/** The id as written in the URL; a stray "%" that is not an escape stays as it is (a 404 then), never a 500. */
function decodeParam(raw: string): string {
  try { return decodeURIComponent(raw); } catch { return raw; }
}

/**
 * One owner's report, read-only (the admin only). The id may be a manager whose account is gone: their clients'
 * documents keep their history, so the page opens without a `users` row and is labelled as deleted. An id that is
 * neither a user nor a deleted manager with clients (a typo) is a 404, not an empty "deleted manager" report.
 */
export default async function OwnerReportPage({ params }: { params: Promise<{ locale: string; ownerId: string }> }) {
  const { locale, ownerId: raw } = await params;
  const ownerId = decodeParam(raw);
  const user = await currentUser();
  if (user.role !== "admin") notFound();
  const db = getDb();
  if (!isReportOwner(db, ownerId)) notFound();
  const t = await getTranslations("reports");
  const owner = getUser(db, ownerId);
  const base = `/api/admin/reports/${encodeURIComponent(ownerId)}`;
  return (
    <>
    <NameCrumb name={owner ? owner.email ?? ownerId : t("deletedManager")} />
    <ReportPanel reportUrl={base} docsUrl={`${base}/documents`} locale={locale} perspective={ownerId === user.userId ? "self" : "other"} linkClients={ownerId === user.userId}
      header={{ title: t("ownerTitle"), description: <>{owner ? <bdi dir="ltr" lang="en">{owner.email ?? ownerId}</bdi> : t("deletedManager")} — {t("ownerIntro")}</> }} />
    </>
  );
}
