export interface ChannelEvidence {
  claim: string;
  source_url: string;
  snippet: string;
}

export interface ChannelDetection {
  has_marketplace_a: boolean;
  has_marketplace_b: boolean;
  has_owned_storefront: boolean;
  has_physical_shop: boolean;
  channels_detected: string[];
  evidence: ChannelEvidence[];
  confidence: number;
}

function value(row: Record<string, unknown>, key: string): string {
  return String(row[key] ?? "").trim();
}

function combinedText(row: Record<string, unknown>): string {
  return Object.values(row).map((item) => String(item ?? "")).join(" ").toLowerCase();
}

function sourceFor(row: Record<string, unknown>, preferred: string): string {
  return value(row, preferred) || value(row, "website_url") || value(row, "source") || "input row";
}

function addEvidence(evidence: ChannelEvidence[], claim: string, source_url: string, snippet: string) {
  evidence.push({ claim, source_url, snippet });
}

export function detectChannels(row: Record<string, unknown>): ChannelDetection {
  const text = combinedText(row);
  const marketplaceAUrl = value(row, "marketplace_a_url");
  const marketplaceBUrl = value(row, "marketplace_b_url");
  const ownedStoreUrl = value(row, "owned_store_url");
  const websiteUrl = value(row, "website_url");
  const evidence: ChannelEvidence[] = [];
  const channels: string[] = [];

  const hasMarketplaceA = Boolean(marketplaceAUrl) || /marketplace_a\.com|marketplace_a seller|marketplace_a profile/.test(text);
  if (hasMarketplaceA) {
    channels.push("Marketplace A");
    addEvidence(
      evidence,
      "Marketplace A seller present",
      sourceFor(row, "marketplace_a_url"),
      marketplaceAUrl ? "Marketplace A URL supplied in input row." : "Input text mentions a Marketplace A seller/profile."
    );
  }

  const hasMarketplaceB = Boolean(marketplaceBUrl) || /marketplace_b\.(com|co\.uk)|marketplace_b store|marketplace_b shop/.test(text);
  if (hasMarketplaceB) {
    channels.push("Marketplace B");
    addEvidence(
      evidence,
      "Marketplace B store present",
      sourceFor(row, "marketplace_b_url"),
      marketplaceBUrl ? "Marketplace B URL supplied in input row." : "Input text mentions a Marketplace B store/shop."
    );
  }

  if (websiteUrl) {
    addEvidence(
      evidence,
      "Public website present",
      websiteUrl,
      "Website URL supplied in input row."
    );
  }

  const hasOwnStore = Boolean(ownedStoreUrl) || /owned_store|myowned_store|webstore|online shop|cart|checkout|e-?commerce|buy online|add to cart/.test(text);
  if (hasOwnStore) {
    channels.push("Own webstore");
    addEvidence(
      evidence,
      ownedStoreUrl || /owned_store|myowned_store/.test(text) ? "Owned storefront present" : "Own website present",
      sourceFor(row, ownedStoreUrl ? "owned_store_url" : "website_url"),
      ownedStoreUrl ? "Owned storefront URL supplied in input row." : "Ecommerce/store language supplied in input row."
    );
  }

  const hasPhysicalShop = /physical shop|retailer|opening hours|address|in-store|in store|shop counter|brick and mortar/.test(text);
  if (hasPhysicalShop) {
    channels.push("Physical shop");
    addEvidence(
      evidence,
      "Physical shop workflow likely",
      sourceFor(row, "website_url"),
      "Input text contains physical shop, address, opening hours, or in-store language."
    );
  }

  return {
    has_marketplace_a: hasMarketplaceA,
    has_marketplace_b: hasMarketplaceB,
    has_owned_storefront: hasOwnStore,
    has_physical_shop: hasPhysicalShop,
    channels_detected: channels,
    evidence,
    confidence: Math.min(5, Math.max(1, evidence.length)),
  };
}
