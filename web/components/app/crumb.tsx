"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/**
 * The breadcrumb's last item, named by the page that knows it (a client page, once its client loads). The top bar
 * and the page are siblings in the app layout, so they share it through this context; a page that names nothing
 * leaves the generic title.
 */
const Ctx = createContext<{ crumb: string | null; setCrumb: (c: string | null) => void }>({ crumb: null, setCrumb: () => {} });

export function CrumbProvider({ children }: { children: ReactNode }) {
  const [crumb, setCrumb] = useState<string | null>(null);
  return <Ctx.Provider value={{ crumb, setCrumb }}>{children}</Ctx.Provider>;
}

export const useCrumb = () => useContext(Ctx).crumb;

/** Names the breadcrumb while the calling page shows, and clears it when the page goes. */
export function useNameCrumb(name: string | null | undefined) {
  const { setCrumb } = useContext(Ctx);
  useEffect(() => {
    setCrumb(name ?? null);
    return () => setCrumb(null);
  }, [name, setCrumb]);
}
