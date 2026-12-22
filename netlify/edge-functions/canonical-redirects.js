// One address per page.
//
// Netlify serves the same file at several addresses: /guides/foo and
// /guides/foo.html, or /listings/ and /listings/index.html. Every page has a
// canonical tag naming the .html version, but that is only a hint, and Search
// Console (Dec 2026) showed Google splitting clicks and impressions between
// both copies of Browse, Find a Builder, Recent Trades and several guides and
// house pages. A 301 settles it.
//
// The target is the .html version because the canonical tags, the sitemap and
// every internal link already use it, so nothing else has to change and no
// one clicking around the site ever hits a redirect.
//
// This is an edge function rather than [[redirects]] rules because those
// treat /listings/ and /listings/index.html as the same path, which turns
// this into a loop. Here the exact requested path is compared.
//
// Deliberately not covered: "/" and /index.html (every nav logo links to
// index.html), /profile and the other account pages (not in search).

const SECTIONS = new Set(["listings", "houses", "commissions", "registry", "guides"]);
const ROOT_PAGES = new Set(["recent-trades", "house-news", "rules", "about", "contact", "privacy"]);

// Returns the canonical path for a duplicate address, or null to leave the
// request alone. Anything with a dot in its last segment is a real file.
export function canonicalPath(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 1) {
    if (SECTIONS.has(parts[0])) return `/${parts[0]}/index.html`;
    if (ROOT_PAGES.has(parts[0])) return `/${parts[0]}.html`;
    return null;
  }
  if (parts.length === 2 && SECTIONS.has(parts[0]) && /^[a-z0-9-]+$/.test(parts[1])) {
    return `/${parts[0]}/${parts[1]}.html`;
  }
  return null;
}

export default async (request) => {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const url = new URL(request.url);
  const target = canonicalPath(url.pathname);
  if (!target) return; // carry on to the page as normal
  url.pathname = target; // keeps ?id= and the other query parameters
  return new Response(null, {
    status: 301,
    headers: { location: url.pathname + url.search, "cache-control": "public, max-age=3600" },
  });
};

export const config = {
  path: [
    "/listings", "/listings/", "/listings/:page([a-z0-9-]+)",
    "/houses", "/houses/", "/houses/:page([a-z0-9-]+)",
    "/commissions", "/commissions/", "/commissions/:page([a-z0-9-]+)",
    "/registry", "/registry/", "/registry/:page([a-z0-9-]+)",
    "/guides", "/guides/", "/guides/:page([a-z0-9-]+)",
    "/recent-trades", "/house-news", "/rules", "/about", "/contact", "/privacy",
  ],
};
