import { unzipSync } from "fflate";

/** The first file of a zip: the Bank of Israel archives hold exactly one. */
export function unzipFirst(bytes: Uint8Array): { name: string; data: Uint8Array } {
  const files = unzipSync(bytes);
  const name = Object.keys(files).find((n) => !n.endsWith("/"));
  if (!name) throw new Error("empty zip archive");
  return { name, data: files[name] };
}
