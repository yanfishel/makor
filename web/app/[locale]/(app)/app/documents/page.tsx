import { getTranslations } from "next-intl/server";
import { DocumentsFilters } from "@/components/DocumentsFilters";
import { DocumentsTable } from "@/components/DocumentsTable";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Pagination } from "@/components/Pagination";
import { ExtractCta } from "@/components/app/ExtractCta";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { dropUnknownClient, filtersHref, filtersKey, parseFilters } from "@/lib/document-filters";
import { documentFacets, listDocuments, listOwnerDocuments, ownerDocumentFacets, ownScope } from "@/lib/documents";
import { isOwnerRole } from "@/lib/users";
import { redirect } from "@/i18n/routing";
import { PAGE_SIZE, clampPage, pageCount, parsePage } from "@/lib/paging";

export const dynamic = "force-dynamic";

/**
 * Every document of the caller, newest first, filtered and paged through the URL (`lib/document-filters.ts`). An admin
 * or manager sees their clients' documents too, each named, with a client filter; a user, their own.
 */
export default async function DocumentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  const query = await searchParams;
  const parsed = parseFilters(query);
  const t = await getTranslations("documents");
  const td = await getTranslations("dashboard");
  const ta = await getTranslations("app");
  const { userId, role } = await currentUser();
  const db = getDb();
  const owner = isOwnerRole(role);
  const ownerFacets = owner ? ownerDocumentFacets(db, userId) : null;
  const facets = ownerFacets ?? documentFacets(db, ownScope(userId));
  // A user has no clients, and an owner's unknown client is a stale link: either way the parameter means nothing.
  const filters = ownerFacets ? dropUnknownClient(parsed, ownerFacets.clients.map((c) => c.id)) : { ...parsed, client: undefined };
  // An owner's stale client leaves the address too, so the URL says what the list shows.
  if (ownerFacets && parsed.client && !filters.client) redirect({ href: filtersHref(filters, parsePage(query.page)), locale });
  const list = (opts: { limit: number; offset?: number }) => (owner ? listOwnerDocuments(db, userId, { ...opts, filters }) : listDocuments(db, ownScope(userId), { ...opts, filters }));
  const total = list({ limit: 1 }).total;
  const page = clampPage(parsePage(query.page), total);
  const { items } = list({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const active = Object.values(filters).some(Boolean);
  const cta = <ExtractCta label={td("extractCta")} short={ta("extract")} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} actions={cta} />
      <DocumentsFilters key={filtersKey(filters)} filters={filters} facets={facets} locale={locale} />
      <section className="space-y-3">
        <p className="font-mono text-xs text-muted-foreground">{t("count", { n: total })}</p>
        {items.length === 0
          ? <EmptyState title={active ? t("noMatch") : td("empty")} action={active ? undefined : cta} />
          : <>
            <DocumentsTable rows={items} locale={locale} clients={owner} />
            <Pagination page={page} total={total} pageSize={PAGE_SIZE} hrefFor={(n) => filtersHref(filters, n)}
              labels={{ prev: td("prev"), next: td("next"), pageOf: td("pageOf", { page, pages: pageCount(total) }) }} />
          </>}
      </section>
    </div>
  );
}
