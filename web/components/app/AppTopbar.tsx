"use client";
import { Link, usePathname } from "@/i18n/routing";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { ThemeToggle, type ThemeLabels } from "@/components/theme/ThemeToggle";
import type { NavItem } from "@/components/app/AppSidebar";
import { useCrumb } from "@/components/app/crumb";

/**
 * The bar above every app page. It names the page only where the sidebar cannot (narrow
 * screens) or where there is a real trail to climb — a stored result under Documents, a client under Clients; the
 * sidebar's logo is the home link, so there is no "Makor" root crumb.
 */
type LeafLabels = { documentTitle: string; clientTitle: string; reportTitle: string };

/** The trail's last item for a nested page: a client page's client by name once the page knows it, else the generic
 * title; null where the page is a section of its own. */
export function leafLabel(pathname: string, labels: LeafLabels, crumb: string | null): string | null {
  if (pathname.startsWith("/app/documents/")) return labels.documentTitle;
  if (pathname.startsWith("/app/clients/")) return crumb ?? labels.clientTitle;
  if (pathname.startsWith("/app/reports/")) return crumb ?? labels.reportTitle;
  return null;
}

export function AppTopbar({ items, labels }: { items: NavItem[]; labels: { language: string; theme: ThemeLabels; documentTitle: string; clientTitle: string; reportTitle: string } }) {
  const pathname = usePathname();
  const section = items.find((it) => (it.href === "/app" ? pathname === "/app" : pathname.startsWith(it.href)));
  const leaf = leafLabel(pathname, labels, useCrumb());
  const nested = leaf && section ? { parent: section, title: leaf } : null;
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur">
      <SidebarTrigger />
      {/* The vertical separator is `self-stretch` from the primitive, so a height would pin it
          to the top of the 56 px bar: the vertical margin is what centres it. */}
      <Separator orientation="vertical" className={nested ? "mx-1 my-4" : "mx-1 my-4 md:hidden"} />
      <Breadcrumb>
        <BreadcrumbList>
          {nested ? (
            <>
              <BreadcrumbItem><BreadcrumbLink asChild><Link href={nested.parent.href}>{nested.parent.label}</Link></BreadcrumbLink></BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem><BreadcrumbPage dir="auto" className="max-w-48 truncate">{nested.title}</BreadcrumbPage></BreadcrumbItem>
            </>
          ) : (
            <BreadcrumbItem className="md:hidden"><BreadcrumbPage>{section?.label ?? ""}</BreadcrumbPage></BreadcrumbItem>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ms-auto flex items-center gap-1"><LanguageSwitch label={labels.language} /><ThemeToggle labels={labels.theme} /></div>
    </header>
  );
}
