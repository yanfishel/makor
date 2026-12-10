import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { payerChipClass } from "@/lib/chip-tone";
import { toneClass } from "@/lib/status-tone";
import { cn } from "@/lib/utils";

/** `local` is none mode: no Anthropic key pays, the local engine runs (the neutral chip). */
export type Payer = "client" | "owner" | "server" | "none" | "local";

/** Who pays for a client's extractions: the client's own key, the owner's key (the viewer's — these pages
 * are the owner's), the server's key, or nobody, which is the state that makes an extraction fail.
 * The key's last four sit in an LTR island: inside the Hebrew label the ellipsis would land on the wrong side. */
export function PayerChip({ payer, clientLast4, ownerLast4 }: { payer: Payer; clientLast4: string | null; ownerLast4: string | null }) {
  const t = useTranslations("clients.payer");
  const last4 = payer === "client" ? clientLast4 : ownerLast4;
  const withKey = (payer === "client" || payer === "owner") && last4;
  return (
    <Badge variant="outline" className={cn("rounded-sm font-mono", toneClass("neutral"), "font-sans", payerChipClass(payer))}>
      {t(payer)}
      {withKey && <> <bdi dir="ltr" lang="en">…{last4}</bdi></>}
    </Badge>
  );
}
