import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { buildSourceMetricsRows } from "../sinks/sourceMetrics.ts";

export interface InspectSummary {
  total_rows: number;
  priority_counts: Record<string, number>;
  evidence_quality_counts: Record<string, number>;
  error_count: number;
  top_prospects: Array<{
    name: string;
    priority_bucket: string;
    priority_score_1_to_100: number;
    evidence_quality_1_to_5: number;
  }>;
  top_source_streams: Array<Record<string, unknown>>;
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

export function inspectLeads(leads: PorcelainLead[]): InspectSummary {
  const priorityCounts: Record<string, number> = {};
  const evidenceQualityCounts: Record<string, number> = {};

  for (const lead of leads) {
    increment(priorityCounts, String(lead.priority_bucket ?? "unknown"));
    increment(evidenceQualityCounts, String(lead.evidence_quality_1_to_5 ?? "unknown"));
  }

  return {
    total_rows: leads.length,
    priority_counts: priorityCounts,
    evidence_quality_counts: evidenceQualityCounts,
    error_count: leads.filter((lead) => (lead.errors ?? []).length > 0).length,
    top_prospects: [...leads]
      .sort((a, b) => Number(b.priority_score_1_to_100 ?? 0) - Number(a.priority_score_1_to_100 ?? 0))
      .slice(0, 10)
      .map((lead) => ({
        name: String(lead.name ?? lead.lead_id ?? ""),
        priority_bucket: String(lead.priority_bucket ?? ""),
        priority_score_1_to_100: Number(lead.priority_score_1_to_100 ?? 0),
        evidence_quality_1_to_5: Number(lead.evidence_quality_1_to_5 ?? 0),
      })),
    top_source_streams: buildSourceMetricsRows(leads).slice(0, 10).map((row) => ({ ...row })),
  };
}

export function renderInspectSummary(summary: InspectSummary): string {
  return [
    `Rows: ${summary.total_rows}`,
    `Errors: ${summary.error_count}`,
    `Priority buckets: ${Object.entries(summary.priority_counts).map(([bucket, count]) => `${bucket}=${count}`).join(", ")}`,
    "Top prospects:",
    ...summary.top_prospects.map((lead) => `- ${lead.name}: ${lead.priority_bucket} ${lead.priority_score_1_to_100}, evidence ${lead.evidence_quality_1_to_5}`),
  ].join("\n");
}
