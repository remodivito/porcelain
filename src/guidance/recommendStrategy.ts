export interface RecommendationSummaryInput {
  requested_reviewable_count?: number;
  p1_count?: number;
  p2_count?: number;
  p3_count?: number;
  top_source_streams?: Array<Record<string, unknown>>;
  errors?: string[];
  missing_reviewable_count?: number;
}

export interface StrategyRecommendation {
  reason: string;
  recommended_command: string;
}

function count(value: unknown): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function bestSource(summary: RecommendationSummaryInput): Record<string, unknown> | undefined {
  return [...(summary.top_source_streams ?? [])].sort((a, b) =>
    count(b.p1_count) + count(b.p2_count) - (count(a.p1_count) + count(a.p2_count))
  )[0];
}

function strategyForSource(source: Record<string, unknown> | undefined): string {
  const sourceText = `${source?.source_type ?? ""} ${source?.source_query ?? ""}`.toLowerCase();
  if (sourceText.includes("price") || sourceText.includes("pricing") || sourceText.includes("pain")) return "competitor-price-watch";
  if (sourceText.includes("stock") || sourceText.includes("availability")) return "stock-availability";
  if (sourceText.includes("comparison") || sourceText.includes("catalogue")) return "storefront-comparison";
  return "balanced";
}

export function recommendStrategyFromSummary(summary: RecommendationSummaryInput): StrategyRecommendation {
  const requested = count(summary.requested_reviewable_count);
  const reviewable = count(summary.p1_count) + count(summary.p2_count);
  if (requested > 0 && reviewable >= requested) {
    return {
      reason: "Requested reviewable lead count is met.",
      recommended_command: "porcelain goal prepare-review-briefs --count 10 --source <latest enriched JSONL> --output-dir review-briefs",
    };
  }

  const source = bestSource(summary);
  const strategy = strategyForSource(source);
  const nextCount = Math.max(1, requested || count(summary.missing_reviewable_count) || 10);
  return {
    reason: source
      ? `Reviewable count is short; best current stream is ${source.source_type ?? "unknown"} / ${source.source_query ?? "unknown"}.`
      : "Reviewable count is short and no winning source stream is available.",
    recommended_command: `porcelain goal seed-leads --count ${nextCount} --strategy ${strategy}`,
  };
}

export function renderStrategyRecommendation(recommendation: StrategyRecommendation): string {
  return [`Reason: ${recommendation.reason}`, `Recommended command: ${recommendation.recommended_command}`].join("\n");
}
