const MARKETPLACE_A_ONLY_REASON = "Only Marketplace A marketplace messaging found; do not use for outreach.";

export interface ContactRoute {
  public_email: string | null;
  contact_form_url: string | null;
  contact_source_url: string | null;
  contact_confidence: number;
}

export type ContactPageFetcher = (url: string) => Promise<string>;

export const CONTACT_PAGE_PATHS = [
  "",
  "/contact",
  "/contact-us",
  "/about",
  "/pages/contact",
  "/pages/about",
] as const;

export const CONTACT_FINDER_CONFIG = {
  MAX_PAGES_PER_ROW: 5,
  MAX_BYTES_PER_PAGE: 500000,
  REQUEST_TIMEOUT_MS: 15000,
} as const;

function stripPrivateHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#64;|&commat;/gi, "@")
    .replace(/&period;|&#46;/gi, ".")
    .replace(/\s*\[at\]\s*/gi, "@")
    .replace(/\s*\(at\)\s*/gi, "@")
    .replace(/\s*\[dot\]\s*/gi, ".")
    .replace(/\s*\(dot\)\s*/gi, ".");
}

function resolveUrl(href: string, sourceUrl: string): string | null {
  try {
    return new URL(href, sourceUrl).toString();
  } catch {
    return null;
  }
}

function extractMailtoEmail(html: string): string | null {
  const match = html.match(/href=["']mailto:([^"'?#]+)[^"']*["']/i);
  if (!match) return null;
  const email = match[1];
  return email ? decodeEntities(email).trim().toLowerCase() : null;
}

function extractVisibleEmail(html: string): string | null {
  const visibleText = decodeEntities(stripPrivateHtml(html).replace(/<[^>]+>/g, " "));
  const matches = visibleText.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  return matches[0]?.toLowerCase() ?? null;
}

function extractContactLink(html: string, sourceUrl: string): string | null {
  const links = Array.from(html.matchAll(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>/gi));
  for (const [, href] of links) {
    if (/^(mailto:|tel:|sms:)/i.test(href)) continue;
    if (/contact|enquir|support|orders?/i.test(href)) {
      const resolved = resolveUrl(decodeEntities(href), sourceUrl);
      if (resolved) return resolved;
    }
  }
  return null;
}

export function detectContactRouteFromHtml(html: string, sourceUrl: string): ContactRoute {
  const publicEmail = extractMailtoEmail(html) ?? extractVisibleEmail(html);
  const contactFormUrl = extractContactLink(html, sourceUrl);

  return {
    public_email: publicEmail,
    contact_form_url: contactFormUrl,
    contact_source_url: publicEmail || contactFormUrl ? sourceUrl : null,
    contact_confidence: publicEmail ? 5 : contactFormUrl ? 3 : 0,
  };
}

async function defaultFetcher(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONTACT_FINDER_CONFIG.REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return "";
    const text = await res.text();
    return text.slice(0, CONTACT_FINDER_CONFIG.MAX_BYTES_PER_PAGE);
  } finally {
    clearTimeout(timeout);
  }
}

export async function findPublicContactRoute(
  websiteUrl: string,
  fetcher: ContactPageFetcher = defaultFetcher
): Promise<ContactRoute> {
  const empty: ContactRoute = {
    public_email: null,
    contact_form_url: null,
    contact_source_url: null,
    contact_confidence: 0,
  };

  if (!websiteUrl.trim()) return empty;

  for (const path of CONTACT_PAGE_PATHS.slice(0, CONTACT_FINDER_CONFIG.MAX_PAGES_PER_ROW)) {
    let url: string;
    try {
      url = new URL(path || "/", websiteUrl).toString();
    } catch {
      continue;
    }

    const html = await fetcher(url);
    if (!html) continue;
    const route = detectContactRouteFromHtml(html.slice(0, CONTACT_FINDER_CONFIG.MAX_BYTES_PER_PAGE), url);
    if (route.public_email || route.contact_form_url) return route;
  }

  return empty;
}

export function detectMarketplaceAOnlyContactRisk(row: Record<string, unknown>): string | null {
  const hasMarketplaceA = Boolean(String(row.marketplace_a_url ?? "").trim());
  const hasOtherContactContext = [
    row.website_url,
    row.marketplace_b_url,
    row.owned_store_url,
    row.public_email,
    row.contact_form_url,
  ].some((value) => Boolean(String(value ?? "").trim()));

  return hasMarketplaceA && !hasOtherContactContext ? MARKETPLACE_A_ONLY_REASON : null;
}
