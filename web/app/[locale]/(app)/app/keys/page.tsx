import { KeysPanel } from "@/components/KeysPanel";

export const dynamic = "force-dynamic";

/** The account's API keys — and, for an admin or manager, their clients' — with New key in the header (`KeysPanel`). */
export default function KeysPage() {
  return <KeysPanel />;
}
