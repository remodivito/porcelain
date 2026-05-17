import type { ChannelDetection, ChannelEvidence } from "./channels.ts";
import type { PorcelainSellerType } from "./types.ts";

export interface SellerClassification {
  seller_type: PorcelainSellerType;
  confidence: number;
  evidence: ChannelEvidence[];
}

function combinedText(row: Record<string, unknown>): string {
  return Object.values(row).map((value) => String(value ?? "")).join(" ").toLowerCase();
}

function evidence(claim: string, snippet: string): ChannelEvidence {
  return { claim, source_url: "input row", snippet };
}

export function classifySellerType(row: Record<string, unknown>, channels: ChannelDetection): SellerClassification {
  const text = combinedText(row);
  const evidenceItems: ChannelEvidence[] = [];

  if (channels.has_physical_shop || /retailer|specialty shop|opening hours|shop address|brick and mortar/.test(text)) {
    evidenceItems.push(evidence("Retailer evidence", "Physical shop, opening hours, address, or retailer language found."));
    return { seller_type: "specialty_retailer", confidence: 4, evidence: evidenceItems };
  }

  if (/label|reissue|new releases|bandcamp|catalogue|catalog/.test(text) && !/used catalog|second hand|pre-owned/.test(text)) {
    evidenceItems.push(evidence("Label or reissue seller evidence", "Label, reissue, Bandcamp, or new-release language found."));
    return { seller_type: "specialty_brand_seller", confidence: 3, evidence: evidenceItems };
  }

  if (/general store|electronics|clothing|home goods|marketplace|broad ecommerce/.test(text) && !/record|catalog|marketplace_a/.test(text)) {
    evidenceItems.push(evidence("General ecommerce evidence", "Broad ecommerce language found without specialty retail evidence."));
    return { seller_type: "general_ecommerce_store", confidence: 3, evidence: evidenceItems };
  }

  if (/hobby|personal collection|small seller|clearing collection|low inventory/.test(text)) {
    evidenceItems.push(evidence("Hobby seller evidence", "Personal, hobby, small seller, or collection-clearing language found."));
    return { seller_type: "hobby_seller", confidence: 3, evidence: evidenceItems };
  }

  if (
    (channels.has_marketplace_a && channels.has_marketplace_b) ||
    (/500\+?|1,?000\+?|thousand|large inventory|serious seller/.test(text) && channels.has_marketplace_a)
  ) {
    evidenceItems.push(evidence("Professional retailer evidence", "Large inventory or serious Marketplace A/Marketplace B online presence found."));
    return { seller_type: "pro_retailer", confidence: 4, evidence: evidenceItems };
  }

  if ((channels.has_marketplace_a || channels.has_marketplace_b) && !channels.has_owned_storefront && !channels.has_physical_shop) {
    evidenceItems.push(evidence("Marketplace-only evidence", "Marketplace URL present without own-store or physical-shop evidence."));
    return { seller_type: "marketplace_only_seller", confidence: 3, evidence: evidenceItems };
  }

  return {
    seller_type: "irrelevant_or_unknown",
    confidence: 1,
    evidence: [evidence("Weak evidence", "No reliable retailer classification evidence found.")],
  };
}
