import type { NavItem } from "@/components/app/AppSidebar";
import { isOwnerRole, type Role } from "@/lib/users";

/**
 * The sidebar's links for a role, in order: the work pages (the rates among them), then clients and reports (the admin's and managers'
 * business, so they lead the account group), then the API keys, settings and, for the admin, users. `label` takes the
 * `app` messages key, which is the item's icon name.
 */
export function navItems(role: Role, label: (key: NavItem["icon"]) => string): NavItem[] {
  const item = (href: NavItem["href"], icon: NavItem["icon"]): NavItem => ({ href, label: label(icon), icon });
  return [
    item("/app", "dashboard"), item("/app/extract", "extract"), item("/app/documents", "documents"), item("/app/registries", "registries"), item("/app/rates", "rates"),
    ...(isOwnerRole(role) ? [item("/app/clients", "clients")] : []),
    ...(role === "admin" ? [item("/app/reports", "reports")] : []),
    item("/app/keys", "keys"), item("/app/settings", "settings"),
    ...(role === "admin" ? [item("/app/users", "users")] : []),
  ];
}
