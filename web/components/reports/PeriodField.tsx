"use client";
import { useTranslations } from "next-intl";
import { DateRangeField, type Range } from "@/components/DateRangeField";

/** The report's period: the documents list's date-range picker (presets included), reporting each pick through `onChange`. */
export function PeriodField({ range, onChange, locale }: { range: Range; onChange: (r: Range) => void; locale: string }) {
  const t = useTranslations("reports");
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      onChange({ from: String(f.get("from") ?? "") || undefined, to: String(f.get("to") ?? "") || undefined });
    }}>
      <span className="text-sm text-muted-foreground">{t("period")}</span>
      <DateRangeField from={range.from} to={range.to} locale={locale} />
    </form>
  );
}
