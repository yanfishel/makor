import { notFound } from "next/navigation";
import { ClientsPanel } from "@/components/clients/ClientsPanel";
import { currentUser } from "@/lib/current-user";
import { NOINDEX } from "@/lib/seo";
import { isOwnerRole } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata = NOINDEX;

/** Admin or manager only: anyone else gets the same 404 as a missing page — the nav never links here for them. */
export default async function ClientsPage() {
  const user = await currentUser();
  if (!isOwnerRole(user.role)) notFound();
  return <ClientsPanel />;
}
