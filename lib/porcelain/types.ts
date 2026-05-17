import type { OutputColumn, ParsedFile } from "../types.ts";
import { ALL_LEAD_COLUMNS, GENERATED_COLUMNS, HUMAN_REVIEW_COLUMNS } from "../../src/config/schema.ts";

export const PORCELAIN_TEMPLATE_ID = "retail-price-monitor-demo";

export const PORCELAIN_RECOMMENDED_INPUT_COLUMNS = [
  "name",
  "website_url",
  "marketplace_a_url",
  "marketplace_b_url",
  "owned_store_url",
  "country",
  "city",
  "source",
  "notes",
] as const;

export const PORCELAIN_OUTPUT_KEYS = GENERATED_COLUMNS;
export const PORCELAIN_HUMAN_REVIEW_KEYS = HUMAN_REVIEW_COLUMNS;

export const PORCELAIN_OUTPUT_COLUMNS: OutputColumn[] = PORCELAIN_OUTPUT_KEYS.map((key) => ({
  key,
  label: key,
}));

export const PORCELAIN_HUMAN_REVIEW_COLUMNS: OutputColumn[] = PORCELAIN_HUMAN_REVIEW_KEYS.map((key) => ({
  key,
  label: key,
}));

export const PORCELAIN_EXPORT_COLUMNS: OutputColumn[] = ALL_LEAD_COLUMNS.map((key) => ({
  key,
  label: key,
}));

export type PorcelainSellerType =
  | "specialty_retailer"
  | "pro_retailer"
  | "hobby_seller"
  | "specialty_brand_seller"
  | "general_ecommerce_store"
  | "marketplace_only_seller"
  | "irrelevant_or_unknown";

export type PorcelainBestAngle =
  | "marketplace_a_as_source_of_truth"
  | "marketplace_a_marketplace_b_stock_sync"
  | "marketplace_a_to_owned_store_stock"
  | "one_inventory_across_online_channels"
  | "manual_migration_help"
  | "competitor_alternative"
  | "ignore"
  | "Marketplace A as source of truth for Marketplace B + Owned store"
  | "Marketplace A <-> Marketplace B stock sync"
  | "Owned store inventory sync for retailers"
  | "Manual migration help"
  | "Competitor alternative";

export type PorcelainSourceType =
  | "marketplace_a_power_seller"
  | "specialty_retailer_website"
  | "specialty_retailer_directory"
  | "search_discovery"
  | "pain_signal"
  | "competitor_pain_signal"
  | "owned_store_retailer"
  | "dad_network"
  | "manual_research"
  | "warm_network"
  | "manual_seed"
  | "apify_dataset"
  | "free_tool_user"
  | "unknown";

export type PorcelainChannelArchetype =
  | "marketplace_a_marketplace_b_owned_store"
  | "marketplace_a_marketplace_b_only"
  | "marketplace_a_owned_store_only"
  | "retailer_own_site_only"
  | "marketplace_a_only_power_seller"
  | "owned_store_retailer_no_marketplace_a"
  | "competitor_pain_signal"
  | "warm_network"
  | "unclear"
  | "ignore";

export type PorcelainPriorityBucket = "P1" | "P2" | "P3" | "P4" | "P5";

export type PorcelainRecommendedNextAction =
  | "verify_evidence"
  | "find_contact_route"
  | "use_contact_form"
  | "review"
  | "wait"
  | "park"
  | "ignore";

export type PorcelainLeadStatus =
  | "new"
  | "needs_evidence_check"
  | "evidence_checked"
  | "ready_for_review"
  | "reviewed"
  | "selected"
  | "bad_fit"
  | "do_not_contact"
  | "parked";

export type PorcelainContactType =
  | "public_business_email"
  | "contact_form"
  | "public_shop_phone_only"
  | "none";

export type EmailVerificationStatus =
  | "valid"
  | "invalid"
  | "catch_all"
  | "accept_all"
  | "unknown"
  | "do_not_mail"
  | "spamtrap"
  | "abuse"
  | "blocked"
  | "greylisted"
  | "mailbox_not_found"
  | "no_dns_entries"
  | "disposable"
  | "not_verified";

export type EmailRecommendedAction =
  | "ok_to_contact_once"
  | "use_contact_form"
  | "manual_review"
  | "do_not_contact";

export type PorcelainPainSignal =
  | "marketplace_a_marketplace_b_sync"
  | "owned_store_inventory_overlap"
  | "multi_channel_stock_drift"
  | "manual_listing_work"
  | "physical_shop_online_stock_drift"
  | "competitor_mention_crateflow"
  | "competitor_mention_crawflow"
  | "competitor_mention_disconnect"
  | "pricing_sync"
  | "bulk_editing"
  | "shipping_workflow"
  | "unknown";

export interface PorcelainResearchSource {
  url: string;
  reason: string;
  snippet?: string | null;
}

export type PorcelainLead = {
  name?: string;
  website_url?: string;
  marketplace_a_url?: string;
  marketplace_b_url?: string;
  owned_store_url?: string;
  country?: string;
  city?: string;
  source?: string;
  notes?: string;

  lead_id?: string;
  seed_id?: string;
  seed_batch_id?: string;
  source_type?: PorcelainSourceType | string;
  source_query?: string;
  source_url?: string;
  source_quality_1_to_5?: number;
  source_reason?: string;
  public_quote?: string;
  seller_type?: PorcelainSellerType;
  country_inferred?: string | null;
  has_marketplace_a?: boolean;
  has_marketplace_b?: boolean;
  has_owned_storefront?: boolean;
  has_physical_shop?: boolean;
  channels_detected?: string[];
  channel_overlap_score_0_to_5?: number;
  channel_archetype?: PorcelainChannelArchetype;
  evidence_quality_1_to_5?: number;
  commercial_readiness_score_1_to_5?: number;
  willingness_to_pay_signal_1_to_5?: number;
  urgency_signal_1_to_5?: number;
  manual_workload_signal_1_to_5?: number;
  ability_to_pay_signal_1_to_5?: number;
  inventory_complexity_score_1_to_5?: number;
  commercial_signal_evidence?: string;
  disqualification_flags?: string[];
  priority_score_1_to_100?: number;
  priority_bucket?: PorcelainPriorityBucket;
  why_ranked_here?: string;
  recommended_next_action?: PorcelainRecommendedNextAction;
  rank_in_action_queue?: number;
  action_queue_rank?: number;
  lead_status?: PorcelainLeadStatus | string;
  warm_intro_possible?: boolean;
  already_contacted?: boolean;
  channel_evidence?: string;
  public_email?: string | null;
  contact_form_url?: string | null;
  contact_source_url?: string | null;
  contact_type?: PorcelainContactType | null;
  contact_confidence?: number;
  contact_confidence_1_to_5?: number;
  email_verification_status?: EmailVerificationStatus | null;
  email_verification_substatus?: string | null;
  email_recommended_action?: EmailRecommendedAction | null;
  email_verified_at?: string | null;
  likely_inventory_scale?: string;
  pain_signals?: PorcelainPainSignal[];
  fit_score_1_to_10?: number;
  confidence_1_to_5?: number;
  why_they_might_care?: string;
  best_angle?: PorcelainBestAngle | string;
  human_review_required?: boolean;
  do_not_contact_reason?: string | null;
  research_sources?: PorcelainResearchSource[];
  last_researched_at?: string;
  porcelain_run_id?: string;
  model_provider?: string | null;
  model_name?: string | null;
  actual_cost_usd?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  web_search_count?: number | null;
  email_verification_count?: number | null;
  pages_fetched_count?: number | null;
  errors?: string[];
  dedupe_flags?: string[];
  last_reviewed_at?: string;
  review_owner?: string;

  review_status?: string;
  human_verified?: boolean;
  reviewer_notes?: string;
  operator_notes?: string;
  next_action?: string;
  assigned_reviewer?: string;
  bad_fit_reason?: string;
  do_not_contact_manual?: boolean;
  action_queue_status?: string;
  evidence_checked?: boolean;
  ready_for_review?: boolean;
};

export interface MergedRows {
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
}

export type PorcelainParsedFile = ParsedFile;
