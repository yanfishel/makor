import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { getMessages, getTranslations } from "next-intl/server";
import { AppSidebar } from "@/components/app/AppSidebar";
import { navItems } from "@/components/app/nav-items";
import { AppTopbar } from "@/components/app/AppTopbar";
import { CrumbProvider } from "@/components/app/crumb";
import { Signature, type SignatureLabels } from "@/components/Signature";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { getConfig } from "@/lib/config";
import { currentUser } from "@/lib/current-user";
import { getDb } from "@/lib/db";
import { pendingWindowMs, trialUsed } from "@/lib/documents";
import { chooseKey, ownKeyInput } from "@/lib/mode";
import { modeSummary } from "@/lib/mode-summary";
import { NOINDEX } from "@/lib/seo";
import { getSettings } from "@/lib/settings";

/** The app is behind sign-in; it never belongs in a search index. */
export const metadata = NOINDEX;

export default async function AppLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const cfg = getConfig();
  const user = await currentUser();
  const db = getDb();
  const settings = getSettings(db, user.userId);
  const used = trialUsed(db, user.userId, new Date(), pendingWindowMs(cfg.engineTimeoutMs));
  const choice = chooseKey(ownKeyInput({ authMode: cfg.authMode, user, ownerHasKey: Boolean(settings.anthropicKeyEnc), trialUsed: used, trialDocs: cfg.trialDocs }));
  const mode = modeSummary({ choice, trialDocs: cfg.trialDocs, trialUsed: used });
  const t = await getTranslations({ locale, namespace: "app" });
  const td = await getTranslations({ locale, namespace: "document" });
  const tc = await getTranslations({ locale, namespace: "clients" });
  const tp = await getTranslations({ locale, namespace: "reports" });
  const items = navItems(user.role, (key) => t(key));
  const theme = { toggle: t("theme.toggle"), light: t("theme.light"), dark: t("theme.dark"), system: t("theme.system") };
  const modeLabels = { local: t("mode.local"), localHint: t("mode.localHint"), byok: t("mode.byok"), byokHint: t("mode.byokHint"), unlimited: t("mode.unlimited"), unlimitedHint: t("mode.unlimitedHint"), keyRequired: t("mode.keyRequired"), keyRequiredHint: t("mode.keyRequiredHint"), trial: t("mode.trial"),
    trialLeft: mode.kind === "trial" ? t("mode.trialLeft", { left: mode.left, total: mode.total }) : "" };
  const userCard = { authMode: cfg.authMode, role: user.role, email: user.email, mode,
    labels: { mode: modeLabels, localUser: t("localUser"), admin: t("user.admin"), menu: t("user.menu"), manageAccount: t("user.manageAccount"), signOut: t("user.signOut"), apiReference: t("docs"), about: t("about") } };
  const defaultOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  const signature = (await getMessages()).signature as SignatureLabels;
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar items={items} locale={locale} user={userCard} version={{ value: cfg.version, label: t("releaseNotes") }} />
      {/* min-w-0: a flex item's automatic minimum is its content's min width, so a wide table would push
          the page past the viewport instead of scrolling inside its own overflow-x-auto wrapper. */}
      <SidebarInset className="min-w-0"><CrumbProvider>
        <AppTopbar items={items} labels={{ language: t("language"), theme, documentTitle: td("title"), clientTitle: tc("detailTitle"), reportTitle: tp("reportCrumb") }} />
        <div className="mx-auto w-full min-w-0 max-w-6xl p-4 sm:p-6">{children}</div>
        <Signature labels={signature} locale={locale} className="mt-auto" />
      </CrumbProvider></SidebarInset>
    </SidebarProvider>
  );
}
