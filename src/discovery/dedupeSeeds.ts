import { createHash } from "node:crypto";

import type { SeedRecord } from "./types.ts";

function text(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function normaliseDomain(value: unknown): string {
  return text(value).replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0] ?? "";
}

export function marketplaceUsername(value: unknown, marker: string): string {
  const normalised = text(value).replace(/^https?:\/\//, "").replace(/^www\./, "");
  const index = normalised.indexOf(marker);
  if (index === -1) return "";
  return normalised.slice(index + marker.length).split(/[/?#]/)[0] ?? "";
}

export function createSeedId(seed: Partial<SeedRecord>): string {
  const basis = [
    text(seed.source_type),
    normaliseDomain(seed.source_url),
    normaliseDomain(seed.website_url),
    marketplaceUsername(seed.marketplace_a_url, "marketplace_a.com/seller/"),
    marketplaceUsername(seed.marketplace_b_url, "marketplace_b.co.uk/str/") || marketplaceUsername(seed.marketplace_b_url, "marketplace_b.com/str/"),
    normaliseDomain(seed.owned_store_url),
    text(seed.name),
  ].join("|");
  return createHash("sha256").update(basis).digest("hex");
}

function identityKeys(seed: SeedRecord): string[] {
  return [
    seed.lead_id_seed ? `seed:${seed.lead_id_seed}` : "",
    seed.seed_id ? `seed:${seed.seed_id}` : "",
    normaliseDomain(seed.website_url) ? `domain:${normaliseDomain(seed.website_url)}` : "",
    marketplaceUsername(seed.marketplace_a_url, "marketplace_a.com/seller/") ? `marketplace_a:${marketplaceUsername(seed.marketplace_a_url, "marketplace_a.com/seller/")}` : "",
    marketplaceUsername(seed.marketplace_b_url, "marketplace_b.co.uk/str/") || marketplaceUsername(seed.marketplace_b_url, "marketplace_b.com/str/")
      ? `marketplace_b:${marketplaceUsername(seed.marketplace_b_url, "marketplace_b.co.uk/str/") || marketplaceUsername(seed.marketplace_b_url, "marketplace_b.com/str/")}`
      : "",
    normaliseDomain(seed.owned_store_url) ? `owned_store:${normaliseDomain(seed.owned_store_url)}` : "",
  ].filter(Boolean);
}

export function dedupeSeeds(seeds: Array<Partial<SeedRecord>>): SeedRecord[] {
  const seen = new Set<string>();
  const deduped: SeedRecord[] = [];

  for (const seed of seeds) {
    const complete: SeedRecord = {
      source_type: seed.source_type ?? "unknown",
      ...seed,
      seed_id: seed.seed_id || seed.lead_id_seed || createSeedId(seed),
    };
    complete.lead_id_seed = complete.lead_id_seed || complete.seed_id;
    const keys = identityKeys(complete);
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    deduped.push(complete);
  }

  return deduped;
}
