import type {
  PorcelainChannelArchetype,
  PorcelainLead,
  PorcelainPriorityBucket,
  PorcelainRecommendedNextAction,
  PorcelainSourceType,
} from "../../lib/porcelain/types.ts";

export const SOURCE_QUALITY_DEFAULTS: Record<PorcelainSourceType, number> = {
  competitor_pain_signal: 5,
  pain_signal: 5,
  warm_network: 5,
  dad_network: 5,
  free_tool_user: 5,
  search_discovery: 3,
  owned_store_retailer: 4,
  specialty_retailer_website: 3,
  specialty_retailer_directory: 3,
  marketplace_a_power_seller: 2,
  apify_dataset: 3,
  manual_research: 3,
  manual_seed: 3,
  unknown: 1,
};

const ARCHETYPE_BONUS: Record<PorcelainChannelArchetype, number> = {
  marketplace_a_marketplace_b_owned_store: 25,
  competitor_pain_signal: 25,
  marketplace_a_marketplace_b_only: 15,
  marketplace_a_owned_store_only: 14,
  retailer_own_site_only: 5,
  marketplace_a_only_power_seller: 0,
  owned_store_retailer_no_marketplace_a: 3,
  warm_network: 18,
  unclear: 0,
  ignore: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function numeric(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function isUkBased(lead: PorcelainLead): boolean {
  const country = `${lead.country ?? ""} ${lead.country_inferred ?? ""}`.toLowerCase();
  return country.includes("united kingdom") || /\buk\b/.test(country) || country.includes("england") || country.includes("scotland") || country.includes("wales");
}

function hasPainSignal(lead: PorcelainLead): boolean {
  const signals = lead.pain_signals ?? [];
  const evidence = `${lead.source_type ?? ""} ${lead.public_quote ?? ""} ${lead.channel_evidence ?? ""} ${lead.why_they_might_care ?? ""}`.toLowerCase();
  return signals.some((signal) => signal !== "unknown") || /competitor|sync|stock drift|inventory|crateflow|crawflow|disconnect/.test(evidence);
}

function shortEvidence(value: unknown, maxLength = 140): string {
  const evidence = text(value).replace(/\s+/g, " ");
  if (evidence.length <= maxLength) return evidence;
  return `${evidence.slice(0, maxLength - 3).replace(/\s+\S*$/, "").trimEnd()}...`;
}

export function sourceQualityFor(lead: Pick<PorcelainLead, "source_type" | "source_quality_1_to_5">): number {
  const explicit = numeric(lead.source_quality_1_to_5, Number.NaN);
  if (Number.isFinite(explicit)) return clamp(Math.round(explicit), 1, 5);
  const sourceType = String(lead.source_type ?? "unknown") as PorcelainSourceType;
  return SOURCE_QUALITY_DEFAULTS[sourceType] ?? SOURCE_QUALITY_DEFAULTS.unknown;
}

export function inferChannelArchetype(lead: PorcelainLead): PorcelainChannelArchetype {
  if (lead.source_type === "warm_network" || lead.source_type === "dad_network") return "warm_network";
  if (lead.source_type === "competitor_pain_signal" || lead.source_type === "pain_signal") return "competitor_pain_signal";
  if (lead.has_marketplace_a && lead.has_marketplace_b && lead.has_owned_storefront) return "marketplace_a_marketplace_b_owned_store";
  if (lead.has_marketplace_a && lead.has_marketplace_b && !lead.has_owned_storefront) return "marketplace_a_marketplace_b_only";
  if (lead.has_marketplace_a && lead.has_owned_storefront && !lead.has_marketplace_b) return "marketplace_a_owned_store_only";
  if (hasPainSignal(lead)) return "competitor_pain_signal";
  if (lead.has_physical_shop && lead.has_owned_storefront && !lead.has_marketplace_a) return "retailer_own_site_only";
  if (lead.has_marketplace_a && !lead.has_marketplace_b && !lead.has_owned_storefront) return "marketplace_a_only_power_seller";
  if (lead.has_owned_storefront && lead.has_physical_shop && !lead.has_marketplace_a) return "owned_store_retailer_no_marketplace_a";
  if (lead.do_not_contact_reason || lead.do_not_contact_manual) return "ignore";
  return "unclear";
}

export function computeEvidenceQuality(lead: PorcelainLead): number {
  const explicit = numeric(lead.evidence_quality_1_to_5, Number.NaN);
  if (Number.isFinite(explicit)) return clamp(Math.round(explicit), 1, 5);

  let quality = 1;
  if (text(lead.source_url)) quality += 1;
  if ((lead.research_sources ?? []).length > 0) quality += 1;
  if (text(lead.channel_evidence)) quality += 1;
  if (lead.public_email || lead.contact_form_url || hasPainSignal(lead)) quality += 1;
  return clamp(quality, 1, 5);
}

function defaultAction(bucket: PorcelainPriorityBucket, lead: PorcelainLead): PorcelainRecommendedNextAction {
  if (lead.do_not_contact_reason || lead.do_not_contact_manual) return "ignore";
  if (bucket === "P1") return "verify_evidence";
  if (bucket === "P2") return "verify_evidence";
  if (bucket === "P3") return lead.public_email || lead.contact_form_url ? "verify_evidence" : "find_contact_route";
  if (bucket === "P4") return "wait";
  return "ignore";
}

function bucketFor(score: number, evidenceQuality: number, lead: PorcelainLead): PorcelainPriorityBucket {
  if (score >= 80 && evidenceQuality >= 4 && !lead.do_not_contact_reason) return "P1";
  if (score >= 60 && evidenceQuality >= 3 && !lead.do_not_contact_reason) return "P2";
  if (score >= 40 && !lead.do_not_contact_reason) return "P3";
  if (score >= 20 && !lead.do_not_contact_reason) return "P4";
  return "P5";
}

function reasonFor(lead: PorcelainLead, archetype: PorcelainChannelArchetype, score: number): string {
  if (lead.do_not_contact_reason || lead.do_not_contact_manual) return "Suppressed by do-not-contact evidence or human review.";
  const disqualificationFlags = lead.disqualification_flags ?? [];
  if (disqualificationFlags.length > 0) return `Parked for disqualification flags: ${disqualificationFlags.join(", ")}. Priority score ${score}.`;
  const commercialReadiness = numeric(lead.commercial_readiness_score_1_to_5, 0);
  const commercialEvidence = shortEvidence(lead.commercial_signal_evidence);
  if (commercialReadiness >= 4 && commercialEvidence) {
    if (archetype === "marketplace_a_marketplace_b_owned_store") return `Ranked for commercial readiness from Marketplace A, Marketplace B, and owned storefront overlap: ${commercialEvidence} Priority score ${score}.`;
    if (archetype === "marketplace_a_owned_store_only") return `Ranked for commercial readiness from Marketplace A and owned storefront evidence: ${commercialEvidence} Priority score ${score}.`;
    if (archetype === "marketplace_a_marketplace_b_only") return `Ranked for commercial readiness from Marketplace A and Marketplace B evidence: ${commercialEvidence} Priority score ${score}.`;
    return `Ranked for strong commercial readiness: ${commercialEvidence} Priority score ${score}.`;
  }
  if (archetype === "marketplace_a_marketplace_b_owned_store") return `Ranked highly because Marketplace A, Marketplace B, and owned storefront overlap is present. Priority score ${score}.`;
  if (archetype === "marketplace_a_owned_store_only") return `Retained as a Owned store wedge prospect because Marketplace A and owned storefront evidence is present even without Marketplace B. Priority score ${score}.`;
  if (archetype === "marketplace_a_marketplace_b_only") return `Ranked for Marketplace A and Marketplace B stock-sync relevance. Priority score ${score}.`;
  if (archetype === "competitor_pain_signal") return `Ranked for public sync or inventory pain evidence. Priority score ${score}.`;
  if (archetype === "warm_network") return `Ranked for warm-network source quality. Priority score ${score}.`;
  if (archetype === "marketplace_a_only_power_seller") return `Parked because only Marketplace A evidence is present without stronger channel overlap, pain, or contact evidence. Priority score ${score}.`;
  return `Ranked from fit, source quality, evidence quality, and contact-route signals. Priority score ${score}.`;
}

export function applyPriorityFields(lead: PorcelainLead): PorcelainLead {
  const sourceQuality = sourceQualityFor(lead);
  const evidenceQuality = computeEvidenceQuality({ ...lead, source_quality_1_to_5: sourceQuality });
  const archetype = inferChannelArchetype(lead);
  const channelOverlap = numeric(lead.channel_overlap_score_0_to_5, 0);
  const commercialReadiness = numeric(lead.commercial_readiness_score_1_to_5, 1);

  let score = 0;
  score += numeric(lead.fit_score_1_to_10, 0) * 6;
  score += channelOverlap * 4;
  score += sourceQuality * 3;
  score += evidenceQuality * 3;
  score += commercialReadiness * 5;
  if (lead.public_email || lead.contact_form_url) score += 8;
  if (hasPainSignal(lead)) score += 4;
  if (isUkBased(lead)) score += 3;
  if (archetype === "marketplace_a_marketplace_b_owned_store") score += 5;
  if (archetype === "marketplace_a_marketplace_b_only" || archetype === "marketplace_a_owned_store_only") score += 5;
  if (archetype === "competitor_pain_signal") score += Math.min(ARCHETYPE_BONUS[archetype] ?? 0, 6);
  if (archetype === "warm_network") score += Math.min(ARCHETYPE_BONUS[archetype] ?? 0, 10);
  if (commercialReadiness <= 2 && channelOverlap >= 4) score -= 25;
  if (commercialReadiness <= 1) score -= 10;
  score -= Math.min(30, (lead.disqualification_flags ?? []).length * 12);
  if (lead.human_review_required) score -= 15;
  if (evidenceQuality <= 2) score -= 30;
  if (lead.already_contacted) score -= 40;
  if (lead.do_not_contact_reason || lead.do_not_contact_manual) score = 0;

  const priorityScore = clamp(Math.round(score), 0, 100);
  const bucket = bucketFor(priorityScore, evidenceQuality, lead);

  return {
    ...lead,
    source_quality_1_to_5: sourceQuality,
    evidence_quality_1_to_5: evidenceQuality,
    channel_archetype: archetype,
    priority_score_1_to_100: priorityScore,
    priority_bucket: bucket,
    why_ranked_here: lead.why_ranked_here || reasonFor(lead, archetype, priorityScore),
    recommended_next_action: lead.recommended_next_action || defaultAction(bucket, lead),
  };
}
