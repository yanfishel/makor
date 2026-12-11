/** A page's tab named by `?tab=`: one of `tabs`, anything else the first (the default, written as the bare path). */
const resolveTab = <T extends string>(tabs: readonly T[], v: string | null): T => ((tabs as readonly string[]).includes(v ?? "") ? (v as T) : tabs[0]);
const tabUrl = <T extends string>(tabs: readonly T[], path: string, tab: T): string => (tab === tabs[0] ? path : `${path}?tab=${tab}`);

/** The client page's tabs, in order. */
export const CLIENT_TABS = ["report", "keys", "anthropic"] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];
export const resolveClientTab = (v: string | null): ClientTab => resolveTab(CLIENT_TABS, v);
/** The address a tab writes: the page's own path, locale prefix included, and `?tab=` unless it is the report. */
export const clientTabUrl = (path: string, tab: ClientTab): string => tabUrl(CLIENT_TABS, path, tab);

/** The clients page's tabs: the list first, then the owner's full report. */
export const CLIENTS_TABS = ["clients", "report"] as const;
export type ClientsTab = (typeof CLIENTS_TABS)[number];
export const resolveClientsTab = (v: string | null): ClientsTab => resolveTab(CLIENTS_TABS, v);
export const clientsTabUrl = (path: string, tab: ClientsTab): string => tabUrl(CLIENTS_TABS, path, tab);
