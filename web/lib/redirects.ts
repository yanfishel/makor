/** Old public URLs kept alive for bookmarks and links outside the app: the API reference lived at /docs. */
export const LEGACY_REDIRECTS = [
  { source: "/docs", destination: "/api-reference", permanent: true },
  { source: "/en/docs", destination: "/api-reference", permanent: true },
  { source: "/he/docs", destination: "/he/api-reference", permanent: true },
];

/**
 * The paths the middleware's matcher skips: anything with a dot, and anything starting with `_next`. No page
 * lives there, yet `/.env` or `/wp-login.php` fits `/[locale]`, and rendering it called Clerk's `auth()` with
 * no middleware behind it — an error in the log for every scanner's probe. As an `afterFiles` rewrite it runs
 * once no real file or static route has answered and before any dynamic page, so it needs no list of files;
 * `/_not-found` is Next's own 404 page. `/api` and `/trpc` stay out: the middleware does run on them.
 */
export const UNROUTABLE_REWRITES = [
  { source: "/:path((?!api|trpc|_next/).*\\..*|_next(?!/).*)", destination: "/_not-found" },
];
