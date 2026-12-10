import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { ReportsOverview } from "@/components/reports/ReportsOverview";
import { currentUser } from "@/lib/current-user";
import { NOINDEX } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX;

/** Admin only: anyone else gets the same 404 as a missing page — the nav never links here for them. */
export default async function ReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await currentUser();
  if (user.role !== "admin") notFound();
  const t = await getTranslations("reports");
  return <div className="space-y-6"><PageHeader title={t("title")} description={t("intro")} /><ReportsOverview locale={locale} /></div>;
}
