import type {
  EmailRecommendedAction,
  EmailVerificationStatus,
  PorcelainContactType,
  PorcelainLead,
  PorcelainLeadStatus,
  PorcelainPainSignal,
  PorcelainResearchSource,
  PorcelainSellerType,
} from "./types";
import { evaluateEmailVerification } from "./emailVerification.ts";
import { createHash } from "node:crypto";
import { applyPriorityFields } from "../../src/prioritisation/score.ts";

const SELLER_TYPES: PorcelainSellerType[] = [
  "specialty_retailer",
  "pro_retailer",
  "hobby_seller",
  "specialty_brand_seller",
  "general_ecommerce_store",
  "marketplace_only_seller",
  "irrelevant_or_unknown",
];

const CONTACT_TYPES: PorcelainContactType[] = [
  "public_business_email",
  "contact_form",
  "public_shop_phone_only",
  "none",
];

const EMAIL_STATUSES: EmailVerificationStatus[] = [
  "valid",
  "invalid",
  "catch_all",
  "accept_all",
  "unknown",
  "do_not_mail",
  "spamtrap",
  "abuse",
  "blocked",
  "greylisted",
  "mailbox_not_found",
  "no_dns_entries",
  "disposable",
  "not_verified",
];

const EMAIL_ACTIONS: EmailRecommendedAction[] = [
  "ok_to_contact_once",
  "use_contact_form",
  "manual_review",
  "do_not_contact",
];

const LEAD_STATUSES: PorcelainLeadStatus[] = [
  "new",
  "needs_evidence_check",
  "evidence_checked",
  "ready_for_review",
  "reviewed",
  "selected",
  "bad_fit",
  "do_not_contact",
  "parked",
];

const PAIN_SIGNALS: PorcelainPainSignal[] = [
  "marketplace_a_marketplace_b_sync",
  "owned_store_inventory_overlap",
  "multi_channel_stock_drift",
  "manual_listing_work",
  "physical_shop_online_stock_drift",
  "competitor_mention_crateflow",
  "competitor_mention_crawflow",
  "competitor_mention_disconnect",
  "pricing_sync",
  "bulk_editing",
  "shipping_workflow",
  "unknown",
];

const MARKETPLACE_A_ONLY_REASON = "Only Marketplace A marketplace messaging found; do not use for outreach.";
const LEGACY_REVIEWER_NOTES_COLUMN = ["girl", "friend_notes"].join("");

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value) || typeof value === "object") return JSON.stringify(value);
  return String(value).trim();
}

function nullableText(value: unknown): string | null {
  const valueText = text(value);
  if (!valueText || valueText.toLowerCase() === "n/a" || valueText.toLowerCase() === "null") return null;
  return valueText;
}

function bool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const lowered = String(value ?? "").trim().toLowerCase();
  return lowered === "true" || lowered === "yes" || lowered === "1";
}

function optionalBool(raw: Record<string, unknown>, key: string): boolean | undefined {
  return Object.prototype.hasOwnProperty.call(raw, key) ? bool(raw[key]) : undefined;
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean);
  const raw = text(value);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((item) => text(item)).filter(Boolean);
  } catch {
    // Fall through to delimiter parsing.
  }
  return raw
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function painSignals(value: unknown): PorcelainPainSignal[] {
  const values = stringArray(value).map((item) => item.toLowerCase());
  const known = values.filter((item): item is PorcelainPainSignal =>
    PAIN_SIGNALS.includes(item as PorcelainPainSignal)
  );
  return known.length > 0 ? known : values.length > 0 ? ["unknown"] : [];
}

function sources(value: unknown): PorcelainResearchSource[] {
  if (Array.isArray(value)) {
    return value
      .map((item): PorcelainResearchSource | null => {
        if (!item || typeof item !== "object") return null;
        const source = item as Record<string, unknown>;
        const url = text(source.url);
        const reason = text(source.reason);
        const snippet = nullableText(source.snippet);
        return url ? { url, reason, snippet } : null;
      })
      .filter((item): item is PorcelainResearchSource => item !== null);
  }

  const raw = text(value);
  if (!raw) return [];
  try {
    return sources(JSON.parse(raw));
  } catch {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({ url: line, reason: "Source listed by model" }));
  }
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(numeric) ? numeric : null;
}

function normaliseLeadIdPart(value: unknown, options: { domain?: boolean } = {}): string {
  let textValue = text(value).toLowerCase();
  if (options.domain) {
    textValue = textValue.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  }
  return textValue.trim();
}

function usernameFromMarketplaceUrl(value: unknown, marker: string): string {
  const raw = normaliseLeadIdPart(value, { domain: true });
  const index = raw.indexOf(marker);
  if (index === -1) return raw;
  return raw.slice(index + marker.length).split(/[/?#]/)[0] ?? "";
}

export function createPorcelainLeadId(lead: Pick<PorcelainLead, "name" | "website_url" | "marketplace_a_url" | "marketplace_b_url" | "owned_store_url" | "source">): string {
  const domain = normaliseLeadIdPart(lead.website_url, { domain: true }).split("/")[0] ?? "";
  const marketplace_a = usernameFromMarketplaceUrl(lead.marketplace_a_url, "marketplace_a.com/seller/");
  const marketplace_b = usernameFromMarketplaceUrl(lead.marketplace_b_url, "marketplace_b.co.uk/str/") || usernameFromMarketplaceUrl(lead.marketplace_b_url, "marketplace_b.com/str/");
  const owned_store = normaliseLeadIdPart(lead.owned_store_url, { domain: true }).split("/")[0] ?? "";
  const name = normaliseLeadIdPart(lead.name);
  const channelKey = [domain, marketplace_a, marketplace_b, owned_store, name].join("|");
  const fallbackKey = [
    normaliseLeadIdPart(lead.name),
    normaliseLeadIdPart(lead.website_url, { domain: true }),
    normaliseLeadIdPart(lead.source),
  ].join("|");
  const basis = [domain, marketplace_a, marketplace_b, owned_store].some(Boolean) ? channelKey : fallbackKey;
  return createHash("sha256").update(basis).digest("hex");
}

function hasEvidence(lead: PorcelainLead): boolean {
  return Boolean(
    lead.channel_evidence?.trim() ||
      (lead.research_sources && lead.research_sources.length > 0) ||
      lead.contact_source_url
  );
}

function hasCommercialSourceEvidence(lead: PorcelainLead): boolean {
  return Boolean(
    lead.commercial_signal_evidence?.trim() ||
      lead.channel_evidence?.trim() ||
      lead.public_quote?.trim() ||
      lead.source_url?.trim() ||
      lead.source_reason?.trim() ||
      (lead.research_sources && lead.research_sources.length > 0) ||
      lead.contact_source_url
  );
}

function isUkBased(lead: PorcelainLead): boolean {
  const country = `${lead.country ?? ""} ${lead.country_inferred ?? ""}`.toLowerCase();
  return country.includes("united kingdom") || /\buk\b/.test(country) || country.includes("england") || country.includes("scotland") || country.includes("wales");
}

function channelCount(lead: PorcelainLead): number {
  return [
    lead.has_marketplace_a,
    lead.has_marketplace_b,
    lead.has_owned_storefront,
    lead.has_physical_shop,
  ].filter(Boolean).length;
}

export function computeChannelOverlapScore(lead: Pick<PorcelainLead, "website_url" | "has_marketplace_a" | "has_marketplace_b" | "has_owned_storefront">): number {
  if (!lead.has_marketplace_a) return 0;
  if (lead.has_marketplace_b && lead.has_owned_storefront) return 5;
  if (lead.has_owned_storefront) return 4;
  if (lead.has_marketplace_b) return 3;
  if (lead.website_url) return 2;
  return 1;
}

function inventoryScore(lead: PorcelainLead): number {
  const scale = `${lead.likely_inventory_scale ?? ""}`.toLowerCase();
  if (/1,?000\+?|thousand/.test(scale)) return 2;
  if (/500\+?|hundreds|large/.test(scale)) return 1;
  return 0;
}

function explicitPainSignalScore(lead: PorcelainLead): number {
  const signals = lead.pain_signals ?? [];
  return signals.some((signal) => signal !== "unknown") ? 2 : 0;
}

function score1To5OrInferred(value: unknown, inferred: number): number {
  return numberOrNull(value) === null ? clamp(inferred, 1, 5, inferred) : clamp(value, 1, 5, inferred);
}

function commercialEvidenceText(lead: PorcelainLead): string {
  return [
    lead.channel_evidence,
    lead.public_quote,
    lead.source_reason,
    lead.why_they_might_care,
    lead.likely_inventory_scale,
    (lead.pain_signals ?? []).join(" "),
    lead.research_sources?.map((source) => `${source.reason} ${source.snippet ?? ""}`).join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function inferInventoryComplexityScore(lead: PorcelainLead): number {
  const overlap = lead.channel_overlap_score_0_to_5 ?? computeChannelOverlapScore(lead);
  const scale = `${lead.likely_inventory_scale ?? ""}`.toLowerCase();
  let score = overlap >= 5 ? 5 : overlap >= 4 ? 4 : overlap >= 3 ? 3 : overlap >= 2 ? 2 : 1;
  if (/1,?000\+?|thousand|large|hundreds/.test(scale)) score = Math.max(score, 4);
  if (/5,?000|10,?000|tens of thousands/.test(scale)) score = 5;
  if (/small|few|under\s*100|<\s*100/.test(scale)) score = Math.min(score, 2);
  return clamp(score, 1, 5, 1);
}

function inferManualWorkloadSignal(lead: PorcelainLead, inventoryComplexity: number): number {
  const evidence = commercialEvidenceText(lead);
  const pain = lead.pain_signals ?? [];
  if (pain.some((signal) => ["manual_listing_work", "bulk_editing", "pricing_sync", "multi_channel_stock_drift", "marketplace_a_marketplace_b_sync", "owned_store_inventory_overlap", "physical_shop_online_stock_drift"].includes(signal))) return 5;
  if (/manual|spreadsheet|bulk|relist|listing|pricing|sync|stock drift|oversell|double.?sell|inventory/.test(evidence)) return inventoryComplexity >= 4 ? 5 : 4;
  if (inventoryComplexity >= 5) return 4;
  if (inventoryComplexity >= 3) return 3;
  return 1;
}

function inferAbilityToPaySignal(lead: PorcelainLead, inventoryComplexity: number): number {
  if (lead.seller_type === "marketplace_only_seller") return inventoryComplexity >= 4 ? 2 : 1;
  if (lead.seller_type === "hobby_seller") return inventoryComplexity >= 4 ? 3 : 1;

  let score = 2;
  if (lead.seller_type === "specialty_retailer" || lead.seller_type === "pro_retailer") score += 1;
  if (lead.source_type === "warm_network" || lead.source_type === "dad_network" || lead.source_type === "free_tool_user") score += 1;
  if (lead.has_physical_shop) score += 1;
  if (lead.has_owned_storefront && (lead.has_marketplace_b || lead.has_marketplace_a)) score += 1;
  if (inventoryComplexity >= 4) score += 1;
  return clamp(score, 1, 5, 2);
}

function inferWillingnessToPaySignal(lead: PorcelainLead, manualWorkload: number, abilityToPay: number): number {
  const evidence = commercialEvidenceText(lead);
  if (lead.source_type === "free_tool_user") return 5;
  if (lead.source_type === "competitor_pain_signal" || lead.source_type === "pain_signal") return 4;
  if (/looking|need|wants?|asked|trial|paid|subscription|problem|pain|frustrat|switch|replace|alternative/.test(evidence)) return 4;
  if ((lead.pain_signals ?? []).some((signal) => signal !== "unknown")) return abilityToPay >= 3 ? 4 : 3;
  if (manualWorkload >= 4 && abilityToPay >= 3) return 3;
  return 1;
}

function inferUrgencySignal(lead: PorcelainLead, manualWorkload: number): number {
  const evidence = commercialEvidenceText(lead);
  if (lead.source_type === "competitor_pain_signal" || lead.source_type === "pain_signal") return 4;
  if (/urgent|today|now|currently|broken|blocked|migrat|switch|replace|looking|help|problem|frustrat|time.?consuming|manual/.test(evidence)) return 4;
  if ((lead.pain_signals ?? []).some((signal) => signal !== "unknown")) return 3;
  if (manualWorkload >= 4 && (lead.channel_overlap_score_0_to_5 ?? 0) >= 4) return 3;
  return 1;
}

function inferCommercialReadinessScore(lead: PorcelainLead): number {
  const values = [
    lead.willingness_to_pay_signal_1_to_5 ?? 1,
    lead.urgency_signal_1_to_5 ?? 1,
    lead.manual_workload_signal_1_to_5 ?? 1,
    lead.ability_to_pay_signal_1_to_5 ?? 1,
    lead.inventory_complexity_score_1_to_5 ?? 1,
  ];
  let score = Math.round(values.reduce((total, value) => total + value, 0) / values.length);
  if (
    score < 3 &&
    (lead.fit_score_1_to_10 ?? 0) >= 6 &&
    Boolean(lead.source_url) &&
    Boolean(lead.public_email || lead.contact_form_url)
  ) {
    score = 3;
  }
  if (
    score < 2 &&
    (lead.source_type === "warm_network" || lead.source_type === "dad_network" || lead.source_type === "free_tool_user")
  ) {
    score = 2;
  }
  if (lead.seller_type === "marketplace_only_seller" && (lead.channel_overlap_score_0_to_5 ?? 0) < 3) score = Math.min(score, 2);
  if (lead.seller_type === "hobby_seller" && (lead.channel_overlap_score_0_to_5 ?? 0) < 4) score = Math.min(score, 2);
  return clamp(score, 1, 5, 1);
}

function inferCommercialSignalEvidence(lead: PorcelainLead): string {
  const parts: string[] = [];
  const overlap = lead.channel_overlap_score_0_to_5 ?? 0;
  if (overlap >= 5) parts.push("Marketplace A, Marketplace B, and owned storefront overlap.");
  else if (lead.has_marketplace_a && lead.has_owned_storefront) parts.push("Marketplace A plus owned storefront overlap.");
  else if (lead.has_marketplace_a && lead.has_marketplace_b) parts.push("Marketplace A plus Marketplace B overlap.");
  if ((lead.pain_signals ?? []).some((signal) => signal !== "unknown")) parts.push(`Pain signals: ${(lead.pain_signals ?? []).join(", ")}.`);
  if (lead.likely_inventory_scale) parts.push(`Inventory scale: ${lead.likely_inventory_scale}.`);
  if (lead.public_quote) parts.push(`Public quote: ${lead.public_quote}.`);
  if (parts.length === 0 && lead.source_reason) parts.push(lead.source_reason);
  if (parts.length === 0 && lead.source_url) parts.push("Public source supports manual review.");
  return parts.join(" ").trim();
}

function inferDisqualificationFlags(lead: PorcelainLead): string[] {
  const flags = new Set<string>();
  if (lead.do_not_contact_reason || lead.do_not_contact_manual) flags.add("do_not_contact");
  if (lead.seller_type === "marketplace_only_seller" && (lead.channel_overlap_score_0_to_5 ?? 0) <= 1) flags.add("marketplace_only_contact_risk");
  if (lead.seller_type === "hobby_seller" && (lead.channel_overlap_score_0_to_5 ?? 0) < 4) flags.add("hobby_seller_language");
  if (
    !hasCommercialSourceEvidence(lead) &&
    lead.source_type !== "warm_network" &&
    lead.source_type !== "dad_network" &&
    lead.source_type !== "free_tool_user"
  ) {
    flags.add("weak_public_evidence");
  }
  return [...flags];
}

function applyCommercialSignals(lead: PorcelainLead, raw: Record<string, unknown>): void {
  lead.commercial_signal_evidence = nullableText(raw.commercial_signal_evidence) ?? inferCommercialSignalEvidence(lead);
  const rawFlags = stringArray(raw.disqualification_flags);
  lead.disqualification_flags = rawFlags.length > 0 ? rawFlags : inferDisqualificationFlags(lead);

  lead.inventory_complexity_score_1_to_5 = score1To5OrInferred(
    raw.inventory_complexity_score_1_to_5,
    inferInventoryComplexityScore(lead)
  );
  lead.manual_workload_signal_1_to_5 = score1To5OrInferred(
    raw.manual_workload_signal_1_to_5,
    inferManualWorkloadSignal(lead, lead.inventory_complexity_score_1_to_5)
  );
  lead.ability_to_pay_signal_1_to_5 = score1To5OrInferred(
    raw.ability_to_pay_signal_1_to_5,
    inferAbilityToPaySignal(lead, lead.inventory_complexity_score_1_to_5)
  );
  lead.willingness_to_pay_signal_1_to_5 = score1To5OrInferred(
    raw.willingness_to_pay_signal_1_to_5,
    inferWillingnessToPaySignal(lead, lead.manual_workload_signal_1_to_5, lead.ability_to_pay_signal_1_to_5)
  );
  lead.urgency_signal_1_to_5 = score1To5OrInferred(
    raw.urgency_signal_1_to_5,
    inferUrgencySignal(lead, lead.manual_workload_signal_1_to_5)
  );
  lead.commercial_readiness_score_1_to_5 = score1To5OrInferred(
    raw.commercial_readiness_score_1_to_5,
    inferCommercialReadinessScore(lead)
  );

  if (!hasCommercialSourceEvidence(lead)) {
    lead.commercial_readiness_score_1_to_5 = Math.min(lead.commercial_readiness_score_1_to_5, 2);
    lead.willingness_to_pay_signal_1_to_5 = Math.min(lead.willingness_to_pay_signal_1_to_5, 2);
    lead.urgency_signal_1_to_5 = Math.min(lead.urgency_signal_1_to_5, 2);
  }
}

export function computePorcelainFitScore(lead: PorcelainLead): number {
  let score = 0;
  if (lead.has_marketplace_a) score += 2;
  if (lead.has_marketplace_b) score += 2;
  if (lead.has_owned_storefront) score += 2;
  if (lead.has_physical_shop) score += 1;
  if (isUkBased(lead)) score += 1;
  if (lead.public_email || lead.contact_form_url) score += 1;
  score += explicitPainSignalScore(lead);
  score += inventoryScore(lead);
  if (lead.seller_type === "specialty_retailer" || lead.seller_type === "pro_retailer") score += 1;

  if (lead.do_not_contact_reason) score = Math.min(score, 3);
  if (lead.seller_type === "hobby_seller" && channelCount(lead) < 2) score = Math.min(score, 5);

  return Math.min(10, Math.max(0, score));
}

function sanitizeSellerType(value: unknown): PorcelainSellerType {
  const sellerType = text(value) as PorcelainSellerType;
  return SELLER_TYPES.includes(sellerType) ? sellerType : "irrelevant_or_unknown";
}

function sanitizeContactType(value: unknown, lead: Pick<PorcelainLead, "public_email" | "contact_form_url">): PorcelainContactType {
  const contactType = text(value) as PorcelainContactType;
  if (CONTACT_TYPES.includes(contactType)) return contactType;
  if (lead.public_email) return "public_business_email";
  if (lead.contact_form_url) return "contact_form";
  return "none";
}

function sanitizeEmailStatus(value: unknown): EmailVerificationStatus {
  const status = text(value) as EmailVerificationStatus;
  return EMAIL_STATUSES.includes(status) ? status : "not_verified";
}

function sanitizeEmailAction(value: unknown, fallback: EmailRecommendedAction): EmailRecommendedAction {
  const action = text(value) as EmailRecommendedAction;
  return EMAIL_ACTIONS.includes(action) ? action : fallback;
}

function sanitizeLeadStatus(value: unknown): PorcelainLeadStatus | undefined {
  const status = text(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") as PorcelainLeadStatus;
  return LEAD_STATUSES.includes(status) ? status : undefined;
}

function evidenceText(lead: PorcelainLead): string {
  return [
    lead.channel_evidence,
    lead.research_sources?.map((source) => `${source.url} ${source.reason}`).join(" "),
    lead.contact_source_url,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function publicEmailHasEvidence(lead: PorcelainLead): boolean {
  if (!lead.public_email) return true;
  if (lead.contact_source_url) return true;
  const evidence = evidenceText(lead);
  return evidence.includes(lead.public_email.toLowerCase()) || evidence.includes("mailto") || evidence.includes("contact");
}

function inferMarketplaceAOnlyContactRisk(lead: PorcelainLead): string | null {
  if (!lead.marketplace_a_url) return null;
  const hasOtherRoute = Boolean(
    lead.website_url ||
      lead.marketplace_b_url ||
      lead.owned_store_url ||
      lead.public_email ||
      lead.contact_form_url
  );
  return hasOtherRoute ? null : MARKETPLACE_A_ONLY_REASON;
}

export function validatePorcelainLeadResult(raw: Record<string, unknown>): PorcelainLead {
  const lead: PorcelainLead = {
    lead_id: nullableText(raw.lead_id) ?? undefined,
    seed_id: nullableText(raw.seed_id) ?? undefined,
    seed_batch_id: nullableText(raw.seed_batch_id) ?? undefined,
    source_type: nullableText(raw.source_type) ?? undefined,
    source_query: nullableText(raw.source_query) ?? undefined,
    source_url: nullableText(raw.source_url) ?? undefined,
    source_quality_1_to_5: numberOrNull(raw.source_quality_1_to_5) === null ? undefined : clamp(raw.source_quality_1_to_5, 1, 5, 3),
    source_reason: nullableText(raw.source_reason) ?? undefined,
    public_quote: nullableText(raw.public_quote) ?? undefined,
    name: nullableText(raw.name) ?? undefined,
    website_url: nullableText(raw.website_url) ?? undefined,
    marketplace_a_url: nullableText(raw.marketplace_a_url) ?? undefined,
    marketplace_b_url: nullableText(raw.marketplace_b_url) ?? undefined,
    owned_store_url: nullableText(raw.owned_store_url) ?? undefined,
    country: nullableText(raw.country) ?? undefined,
    city: nullableText(raw.city) ?? undefined,
    source: nullableText(raw.source) ?? undefined,
    notes: nullableText(raw.notes) ?? undefined,
    seller_type: sanitizeSellerType(raw.seller_type),
    country_inferred: nullableText(raw.country_inferred),
    has_marketplace_a: optionalBool(raw, "has_marketplace_a"),
    has_marketplace_b: optionalBool(raw, "has_marketplace_b"),
    has_owned_storefront: optionalBool(raw, "has_owned_storefront"),
    has_physical_shop: optionalBool(raw, "has_physical_shop"),
    channels_detected: stringArray(raw.channels_detected),
    channel_overlap_score_0_to_5: clamp(raw.channel_overlap_score_0_to_5, 0, 5, 0),
    channel_archetype: nullableText(raw.channel_archetype) as PorcelainLead["channel_archetype"],
    evidence_quality_1_to_5: numberOrNull(raw.evidence_quality_1_to_5) === null ? undefined : clamp(raw.evidence_quality_1_to_5, 1, 5, 1),
    priority_score_1_to_100: numberOrNull(raw.priority_score_1_to_100) === null ? undefined : clamp(raw.priority_score_1_to_100, 0, 100, 0),
    priority_bucket: nullableText(raw.priority_bucket) as PorcelainLead["priority_bucket"],
    why_ranked_here: text(raw.why_ranked_here),
    recommended_next_action: nullableText(raw.recommended_next_action) as PorcelainLead["recommended_next_action"],
    lead_status: sanitizeLeadStatus(raw.lead_status),
    rank_in_action_queue: numberOrNull(raw.rank_in_action_queue ?? raw.action_queue_rank) === null ? undefined : clamp(raw.rank_in_action_queue ?? raw.action_queue_rank, 0, 1000000, 0),
    action_queue_rank: numberOrNull(raw.rank_in_action_queue ?? raw.action_queue_rank) === null ? undefined : clamp(raw.rank_in_action_queue ?? raw.action_queue_rank, 0, 1000000, 0),
    warm_intro_possible: bool(raw.warm_intro_possible),
    already_contacted: bool(raw.already_contacted),
    channel_evidence: text(raw.channel_evidence),
    public_email: nullableText(raw.public_email),
    contact_form_url: nullableText(raw.contact_form_url),
    contact_source_url: nullableText(raw.contact_source_url),
    contact_confidence: clamp(raw.contact_confidence, 0, 5, 0),
    contact_confidence_1_to_5: clamp(raw.contact_confidence_1_to_5 ?? raw.contact_confidence, 0, 5, 0),
    likely_inventory_scale: text(raw.likely_inventory_scale),
    pain_signals: painSignals(raw.pain_signals),
    confidence_1_to_5: clamp(raw.confidence_1_to_5, 1, 5, 1),
    why_they_might_care: text(raw.why_they_might_care),
    best_angle: text(raw.best_angle),
    human_review_required: bool(raw.human_review_required),
    do_not_contact_reason: nullableText(raw.do_not_contact_reason),
    research_sources: sources(raw.research_sources),
    last_researched_at: nullableText(raw.last_researched_at) ?? new Date().toISOString(),
    porcelain_run_id: text(raw.porcelain_run_id) || "porcelain-local",
    model_provider: nullableText(raw.model_provider),
    model_name: nullableText(raw.model_name),
    actual_cost_usd: numberOrNull(raw.actual_cost_usd),
    input_tokens: numberOrNull(raw.input_tokens),
    output_tokens: numberOrNull(raw.output_tokens),
    web_search_count: numberOrNull(raw.web_search_count),
    email_verification_count: numberOrNull(raw.email_verification_count),
    pages_fetched_count: numberOrNull(raw.pages_fetched_count),
    errors: stringArray(raw.errors),
    dedupe_flags: stringArray(raw.dedupe_flags),
    last_reviewed_at: text(raw.last_reviewed_at),
    review_owner: text(raw.review_owner),
    review_status: text(raw.review_status),
    human_verified: bool(raw.human_verified),
    reviewer_notes: text(raw.reviewer_notes ?? raw[LEGACY_REVIEWER_NOTES_COLUMN]),
    operator_notes: text(raw.operator_notes),
    next_action: text(raw.next_action),
    assigned_reviewer: text(raw.assigned_reviewer),
    bad_fit_reason: text(raw.bad_fit_reason),
    do_not_contact_manual: bool(raw.do_not_contact_manual),
    action_queue_status: text(raw.action_queue_status),
    evidence_checked: bool(raw.evidence_checked),
    ready_for_review: bool(raw.ready_for_review),
  };

  lead.lead_id = lead.lead_id || createPorcelainLeadId(lead);
  lead.channel_overlap_score_0_to_5 = computeChannelOverlapScore(lead);
  lead.contact_type = sanitizeContactType(raw.contact_type, lead);
  const emailVerification = evaluateEmailVerification(lead.public_email, {
    providerStatus: sanitizeEmailStatus(raw.email_verification_status),
    substatus: nullableText(raw.email_verification_substatus),
    verifiedAt: nullableText(raw.email_verified_at),
  });
  lead.email_verification_status = emailVerification.email_verification_status;
  lead.email_verification_substatus = emailVerification.email_verification_substatus;
  lead.email_recommended_action = sanitizeEmailAction(raw.email_recommended_action, lead.contact_form_url && !lead.public_email ? "use_contact_form" : emailVerification.email_recommended_action);
  lead.email_verified_at = emailVerification.email_verified_at;

  lead.do_not_contact_reason = lead.do_not_contact_reason ?? inferMarketplaceAOnlyContactRisk(lead);

  if (!publicEmailHasEvidence(lead)) {
    lead.public_email = null;
    lead.human_review_required = true;
  }

  const evidencePresent = hasEvidence(lead);
  if (!evidencePresent) {
    lead.human_review_required = true;
    lead.confidence_1_to_5 = Math.min(lead.confidence_1_to_5 ?? 1, 2);
  }

  let score = raw.fit_score_1_to_10 === undefined
    ? computePorcelainFitScore(lead)
    : clamp(raw.fit_score_1_to_10, 0, 10, computePorcelainFitScore(lead));

  if (lead.seller_type === "hobby_seller" && (lead.channel_overlap_score_0_to_5 ?? 0) < 4) score = Math.min(score, 5);
  if (lead.do_not_contact_manual) {
    lead.do_not_contact_reason = lead.do_not_contact_reason ?? "Manual do-not-contact flag from human review.";
  }
  if (lead.do_not_contact_reason) {
    lead.email_recommended_action = "do_not_contact";
    score = Math.min(score, 3);
  }

  lead.fit_score_1_to_10 = score;
  applyCommercialSignals(lead, raw);

  lead.fit_score_1_to_10 = score;
  lead.confidence_1_to_5 = clamp(lead.confidence_1_to_5, 1, 5, evidencePresent ? 3 : 2);
  lead.human_review_required = Boolean(lead.human_review_required);
  lead.lead_status = lead.lead_status ?? (lead.do_not_contact_reason || lead.do_not_contact_manual
    ? "do_not_contact"
    : lead.human_review_required
      ? "needs_evidence_check"
      : "new");

  return applyPriorityFields(lead);
}

export function serializePorcelainLeadForSheet(lead: PorcelainLead): Record<string, string | number | boolean | null> {
  return {
    lead_id: lead.lead_id ?? "",
    seed_id: lead.seed_id ?? "",
    seed_batch_id: lead.seed_batch_id ?? "",
    source_type: lead.source_type ?? "",
    source_query: lead.source_query ?? "",
    source_url: lead.source_url ?? "",
    source_quality_1_to_5: lead.source_quality_1_to_5 ?? "",
    source_reason: lead.source_reason ?? "",
    name: lead.name ?? "",
    website_url: lead.website_url ?? "",
    marketplace_a_url: lead.marketplace_a_url ?? "",
    marketplace_b_url: lead.marketplace_b_url ?? "",
    owned_store_url: lead.owned_store_url ?? "",
    seller_type: lead.seller_type ?? "",
    country_inferred: lead.country_inferred ?? "",
    has_marketplace_a: Boolean(lead.has_marketplace_a),
    has_marketplace_b: Boolean(lead.has_marketplace_b),
    has_owned_storefront: Boolean(lead.has_owned_storefront),
    has_physical_shop: Boolean(lead.has_physical_shop),
    channels_detected: (lead.channels_detected ?? []).join(", "),
    channel_overlap_score_0_to_5: lead.channel_overlap_score_0_to_5 ?? 0,
    channel_archetype: lead.channel_archetype ?? "",
    evidence_quality_1_to_5: lead.evidence_quality_1_to_5 ?? "",
    commercial_readiness_score_1_to_5: lead.commercial_readiness_score_1_to_5 ?? "",
    willingness_to_pay_signal_1_to_5: lead.willingness_to_pay_signal_1_to_5 ?? "",
    urgency_signal_1_to_5: lead.urgency_signal_1_to_5 ?? "",
    manual_workload_signal_1_to_5: lead.manual_workload_signal_1_to_5 ?? "",
    ability_to_pay_signal_1_to_5: lead.ability_to_pay_signal_1_to_5 ?? "",
    inventory_complexity_score_1_to_5: lead.inventory_complexity_score_1_to_5 ?? "",
    commercial_signal_evidence: lead.commercial_signal_evidence ?? "",
    disqualification_flags: (lead.disqualification_flags ?? []).join(", "),
    priority_score_1_to_100: lead.priority_score_1_to_100 ?? "",
    priority_bucket: lead.priority_bucket ?? "",
    why_ranked_here: lead.why_ranked_here ?? "",
    recommended_next_action: lead.recommended_next_action ?? "",
    lead_status: lead.lead_status ?? "",
    rank_in_action_queue: lead.rank_in_action_queue ?? lead.action_queue_rank ?? "",
    warm_intro_possible: Boolean(lead.warm_intro_possible),
    already_contacted: Boolean(lead.already_contacted),
    channel_evidence: lead.channel_evidence ?? "",
    public_email: lead.public_email ?? "",
    contact_form_url: lead.contact_form_url ?? "",
    contact_source_url: lead.contact_source_url ?? "",
    contact_type: lead.contact_type ?? "none",
    contact_confidence_1_to_5: lead.contact_confidence_1_to_5 ?? lead.contact_confidence ?? 0,
    email_verification_status: lead.email_verification_status ?? "not_verified",
    email_verification_substatus: lead.email_verification_substatus ?? "",
    email_recommended_action: lead.email_recommended_action ?? "manual_review",
    email_verified_at: lead.email_verified_at ?? "",
    likely_inventory_scale: lead.likely_inventory_scale ?? "",
    pain_signals: (lead.pain_signals ?? []).join(", "),
    fit_score_1_to_10: lead.fit_score_1_to_10 ?? 0,
    confidence_1_to_5: lead.confidence_1_to_5 ?? 1,
    why_they_might_care: lead.why_they_might_care ?? "",
    best_angle: lead.best_angle ?? "",
    human_review_required: Boolean(lead.human_review_required),
    do_not_contact_reason: lead.do_not_contact_reason ?? "",
    research_sources: (lead.research_sources ?? []).map((source) => `${source.url} - ${source.reason}${source.snippet ? ` - ${source.snippet}` : ""}`).join("\n"),
    last_researched_at: lead.last_researched_at ?? "",
    porcelain_run_id: lead.porcelain_run_id ?? "porcelain-local",
    model_provider: lead.model_provider ?? "",
    model_name: lead.model_name ?? "",
    actual_cost_usd: lead.actual_cost_usd ?? "",
    input_tokens: lead.input_tokens ?? "",
    output_tokens: lead.output_tokens ?? "",
    web_search_count: lead.web_search_count ?? "",
    email_verification_count: lead.email_verification_count ?? "",
    pages_fetched_count: lead.pages_fetched_count ?? "",
    errors: (lead.errors ?? []).join("\n"),
    last_reviewed_at: lead.last_reviewed_at ?? "",
    review_owner: lead.review_owner ?? "",
    review_status: lead.review_status ?? "",
    human_verified: Boolean(lead.human_verified),
    reviewer_notes: lead.reviewer_notes ?? "",
    operator_notes: lead.operator_notes ?? "",
    next_action: lead.next_action ?? "",
    assigned_reviewer: lead.assigned_reviewer ?? "",
    bad_fit_reason: lead.bad_fit_reason ?? "",
    do_not_contact_manual: Boolean(lead.do_not_contact_manual),
    action_queue_status: lead.action_queue_status ?? "",
    evidence_checked: Boolean(lead.evidence_checked),
    ready_for_review: Boolean(lead.ready_for_review),
  };
}
