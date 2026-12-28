import { Tip } from "@/components/Tip";
import { releaseUrl } from "@/lib/version";

/** The release this server runs, under the user card; opens its notes on GitHub. A dev build has none, so it is plain
 * text. Hidden when the sidebar is collapsed to icons: a version does not fit there. */
export function AppVersion({ version, label }: { version: string; label: string }) {
  const url = releaseUrl(version);
  return (
    <div className="flex justify-center text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
      {url
        ? <Tip text={label} dir="auto"><a href={url} target="_blank" rel="noopener noreferrer" dir="ltr" aria-label={`${label}: ${version}`} className="rounded-sm px-1 hover:text-sidebar-foreground hover:underline">{version}</a></Tip>
        : <span dir="ltr" className="px-1">{version}</span>}
    </div>
  );
}
