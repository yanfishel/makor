import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A native <select> styled like the inputs, with the chevron the shadcn Select draws: one copy for every form that needs a plain select. */
export const SELECT_CLASS = "h-8 w-full appearance-none rounded-lg border border-input bg-transparent pe-7 ps-2.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export const Chevron = () => <svg className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

export function NativeSelect({ className, wrapperClassName, ...props }: ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative block", wrapperClassName)}>
      <select className={cn(SELECT_CLASS, className)} {...props} />
      <Chevron />
    </span>
  );
}
