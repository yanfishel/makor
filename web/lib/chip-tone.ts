/** Engine (ollama / anthropic), source (web / api) and payer (server / owner / client / none) chips: one token colour each, spelled out
 * in full so Tailwind emits the classes; an unknown value falls back to the neutral chip. */
const NEUTRAL = "border-border bg-muted text-muted-foreground";
const ENGINE: Record<string, string> = {
  ollama: "border-engine-ollama/25 bg-engine-ollama/10 text-engine-ollama",
  anthropic: "border-engine-anthropic/25 bg-engine-anthropic/10 text-engine-anthropic",
};
const SOURCE: Record<string, string> = {
  ui: "border-source-ui/25 bg-source-ui/10 text-source-ui",
  api: "border-source-api/25 bg-source-api/10 text-source-api",
};
export function engineChipClass(backend: string | null | undefined): string {
  return (backend && ENGINE[backend]) || NEUTRAL;
}
export function sourceChipClass(source: string | null | undefined): string {
  return (source && SOURCE[source]) || NEUTRAL;
}
const PAYER: Record<string, string> = {
  server: "border-payer-server/25 bg-payer-server/10 text-payer-server",
  owner: "border-payer-owner/25 bg-payer-owner/10 text-payer-owner",
  client: "border-payer-client/25 bg-payer-client/10 text-payer-client",
  none: "border-destructive/25 bg-destructive/10 text-destructive",
};
/** Who pays for a client's extractions; "none" is the destructive tone, an unknown payer the neutral chip. */
export function payerChipClass(payer: string | null | undefined): string {
  return (payer && PAYER[payer]) || NEUTRAL;
}
