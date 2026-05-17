import { classifySellerType } from "../../lib/porcelain/classifier.ts";
import { detectChannels } from "../../lib/porcelain/channels.ts";
import { findPublicContactRoute } from "../../lib/porcelain/contact.ts";
import type { PorcelainLead } from "../../lib/porcelain/types.ts";

export interface GatherOptions {
  dryRun?: boolean;
}

export async function gatherRowEvidence(row: Record<string, string>, options: GatherOptions = {}): Promise<Partial<PorcelainLead>> {
  const detected = detectChannels(row);
  const classification = classifySellerType(row, detected);
  const contact = !options.dryRun && row.website_url
    ? await findPublicContactRoute(row.website_url).catch(() => null)
    : null;

  return {
    ...row,
    seller_type: classification.seller_type,
    ...(detected.has_marketplace_a ? { has_marketplace_a: true } : {}),
    ...(detected.has_marketplace_b ? { has_marketplace_b: true } : {}),
    ...(detected.has_owned_storefront ? { has_owned_storefront: true } : {}),
    ...(detected.has_physical_shop ? { has_physical_shop: true } : {}),
    channels_detected: detected.channels_detected,
    channel_evidence: detected.evidence.map((item) => `${item.claim}: ${item.snippet} Source: ${item.source_url}`).join("\n"),
    public_email: contact?.public_email ?? undefined,
    contact_form_url: contact?.contact_form_url ?? undefined,
    contact_source_url: contact?.contact_source_url ?? undefined,
    contact_confidence_1_to_5: contact?.contact_confidence ?? undefined,
    contact_type: contact?.public_email ? "public_business_email" : contact?.contact_form_url ? "contact_form" : "none",
    confidence_1_to_5: detected.confidence,
    pages_fetched_count: options.dryRun ? 0 : contact ? 1 : 0,
  };
}

export async function gatherRows(rows: Record<string, string>[], options: GatherOptions = {}): Promise<Partial<PorcelainLead>[]> {
  const gathered: Partial<PorcelainLead>[] = [];
  for (const row of rows) {
    gathered.push(await gatherRowEvidence(row, options));
  }
  return gathered;
}
