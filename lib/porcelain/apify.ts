export interface ApifyActorItem {
  input_url?: string;
  pages_visited?: number;
  public_emails?: string[];
  contact_form_url?: string | null;
  marketplace_a_urls?: string[];
  marketplace_b_urls?: string[];
  owned_store_signals?: string[];
  physical_shop_signals?: string[];
  source_urls?: string[];
}

export interface NormalizedApifyProspect {
  website_url: string;
  public_email?: string;
  contact_form_url?: string;
  contact_source_url?: string;
  marketplace_a_url?: string;
  marketplace_b_url?: string;
  pages_fetched_count: number;
  research_sources: Array<{ url: string; reason: string; snippet?: string | null }>;
  notes?: string;
}

export function normalizeApifyDatasetItems(items: ApifyActorItem[]): NormalizedApifyProspect[] {
  return items.map((item) => {
    const notes = [
      ...(item.owned_store_signals ?? []).map((signal) => `Owned store signal: ${signal}`),
      ...(item.physical_shop_signals ?? []).map((signal) => `Physical shop signal: ${signal}`),
    ].join("\n");
    const sourceUrls = item.source_urls?.length ? item.source_urls : item.input_url ? [item.input_url] : [];
    return {
      website_url: item.input_url ?? "",
      public_email: item.public_emails?.[0],
      contact_form_url: item.contact_form_url ?? undefined,
      contact_source_url: item.contact_form_url ?? item.input_url,
      marketplace_a_url: item.marketplace_a_urls?.[0],
      marketplace_b_url: item.marketplace_b_urls?.[0],
      pages_fetched_count: item.pages_visited ?? sourceUrls.length,
      research_sources: sourceUrls.map((url) => ({ url, reason: "Imported from Apify dataset", snippet: null })),
      notes,
    };
  });
}
