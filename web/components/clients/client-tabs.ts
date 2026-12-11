/** A page's tab named by `?tab=`: one of `tabs`, anything else the first (the default, written as no parameter). */
const resolveTab = <T extends string>(tabs: readonly T[], v: string | null): T => ((tabs as readonly string[]).includes(v ?? "") ? (v as T) : tabs[0]);

/** The address a tab writes: the page's own path, locale prefix included, its other parameters (a period) kept, and
 * `tab` set — or dropped for the default tab. */
function tabUrl<T extends string>(tabs: readonly T[], path: string, search: string, tab: T): string {
  const params = new URLSearchParams(search);
  if (tab === tabs[0]) params.delete("tab"); else params.set("tab", tab);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** The client page's tabs, in order. */
export const CLIENT_TABS = ["report", "documents", "keys"] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];
export const resolveClientTab = (v: string | null): ClientTab => resolveTab(CLIENT_TABS, v);
export const clientTabUrl = (path: string, search: string, tab: ClientTab): string => tabUrl(CLIENT_TABS, path, search, tab);

/** The clients page's tabs: the list first, then the owner's full report. */
export const CLIENTS_TABS = ["clients", "report"] as const;
export type ClientsTab = (typeof CLIENTS_TABS)[number];
export const resolveClientsTab = (v: string | null): ClientsTab => resolveTab(CLIENTS_TABS, v);
export const clientsTabUrl = (path: string, search: string, tab: ClientsTab): string => tabUrl(CLIENTS_TABS, path, search, tab);
