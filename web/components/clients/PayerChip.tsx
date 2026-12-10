import { useTranslations } from "next-intl";
import { StatusBadge } from "@/components/StatusBadge";
import { payerChipClass } from "@/lib/chip-tone";
import { cn } from "@/lib/utils";

/** `local` is none mode: no Anthropic key pays, the local engine runs (the neutral chip). */
export type Payer = "client" | "owner" | "server" | "none" | "local";

/** Who pays for a client's extractions: the client's own key, the owner's key (the viewer's — these pages
 * are the owner's), the server's key, or nobody, which is the state that makes an extraction fail. */
export function PayerChip({ payer, clientLast4, ownerLast4 }: { payer: Payer; clientLast4: string | null; ownerLast4: string | null }) {
  const t = useTranslations("clients.payer");
  const last4 = payer === "client" ? clientLast4 : ownerLast4;
  return <StatusBadge value={t(payer, { last4: last4 ?? "" })} tone="neutral" className={cn("font-sans", payerChipClass(payer))} />;
}
