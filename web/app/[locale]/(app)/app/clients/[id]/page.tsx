import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClientDetail } from "@/components/clients/ClientDetail";
import { PageHeader } from "@/components/PageHeader";
import { getClient } from "@/lib/clients";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { NOINDEX } from "@/lib/seo";
import { isOwnerRole } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX;

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!isOwnerRole(user.role) || !getClient(getDb(), user.userId, id)) notFound();
  const t = await getTranslations("clients");
  return <div className="space-y-6"><PageHeader title={t("detailTitle")} description={t("detailIntro")} /><ClientDetail id={id} /></div>;
}
