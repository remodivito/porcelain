import type { PorcelainSourceType } from "../../lib/porcelain/types.ts";

export interface SeedRecord {
  lead_id_seed?: string;
  seed_id?: string;
  seed_batch_id?: string;
  source_type: PorcelainSourceType | string;
  source_query?: string;
  source_url?: string;
  source_reason?: string;
  source_quality_1_to_5?: number;
  name?: string;
  website_url?: string;
  marketplace_a_url?: string;
  marketplace_b_url?: string;
  owned_store_url?: string;
  country?: string;
  city?: string;
  public_quote?: string;
  notes?: string;
}

export interface QueryPackQuery {
  query: string;
  source_type: PorcelainSourceType | string;
  source_quality_1_to_5: number;
  country?: string;
  limit: number;
  preferred_country?: string;
  notes?: string;
}

export interface QueryPack {
  id: string;
  description?: string;
  target_customer?: string;
  default_target: number;
  candidate_multiplier: number;
  default_source_type: PorcelainSourceType | string;
  default_country?: string;
  per_query_limit: number;
  queries: QueryPackQuery[];
  dedupe_by?: string[];
  notes?: string;
}
