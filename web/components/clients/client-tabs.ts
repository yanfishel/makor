/** The client page's tabs, in order; `?tab=` names one, and anything else lands on the report. */
export const CLIENT_TABS = ["report", "keys", "anthropic"] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];

export const resolveClientTab = (v: string | null): ClientTab => ((CLIENT_TABS as readonly string[]).includes(v ?? "") ? (v as ClientTab) : "report");
