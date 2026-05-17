import fs from "node:fs/promises";
import path from "node:path";
import Papa from "papaparse";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { SOURCE_METRICS_COLUMNS } from "../config/schema.ts";

export interface SourceMetricsRow {
  seed_batch_id: string;
  source_type: string;
  source_query: string;
  raw_candidates_count: number;
  deduped_candidates_count: number;
  p1_count: number;
  p2_count: number;
  strong_leads_count: number;
  needs_review_count: number;
  has_contact_route_count: number;
  ignored_count: number;
  average_priority_score: number;
  average_fit_score: number;
}

function keyFor(lead: PorcelainLead): string {
  return `${lead.seed_batch_id || "unknown"}\t${lead.source_type || "unknown"}\t${lead.source_query || "unknown"}`;
}

export function buildSourceMetricsRows(leads: PorcelainLead[]): SourceMetricsRow[] {
  const groups = new Map<string, PorcelainLead[]>();
  for (const lead of leads) {
    const key = keyFor(lead);
    groups.set(key, [...(groups.get(key) ?? []), lead]);
  }

  return Array.from(groups.entries()).map(([key, rows]) => {
    const [seedBatchId, sourceType, sourceQuery] = key.split("\t");
    const avg = (field: keyof Pick<PorcelainLead, "priority_score_1_to_100" | "fit_score_1_to_10">) =>
      rows.length === 0 ? 0 : Math.round((rows.reduce((total, lead) => total + Number(lead[field] ?? 0), 0) / rows.length) * 10) / 10;
    const uniqueSeeds = new Set(rows.map((lead) => lead.seed_id || lead.lead_id).filter(Boolean));
    return {
      seed_batch_id: seedBatchId,
      source_type: sourceType,
      source_query: sourceQuery,
      raw_candidates_count: rows.length,
      deduped_candidates_count: uniqueSeeds.size || rows.length,
      p1_count: rows.filter((lead) => lead.priority_bucket === "P1").length,
      p2_count: rows.filter((lead) => lead.priority_bucket === "P2").length,
      strong_leads_count: rows.filter((lead) => Number(lead.fit_score_1_to_10 ?? 0) >= 8 && !lead.do_not_contact_reason).length,
      needs_review_count: rows.filter((lead) => lead.human_review_required).length,
      has_contact_route_count: rows.filter((lead) => lead.public_email || lead.contact_form_url).length,
      ignored_count: rows.filter((lead) => lead.priority_bucket === "P5" || lead.do_not_contact_reason || lead.do_not_contact_manual).length,
      average_priority_score: avg("priority_score_1_to_100"),
      average_fit_score: avg("fit_score_1_to_10"),
    };
  });
}

export async function writeSourceMetricsCsv(outputPath: string, leads: PorcelainLead[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, Papa.unparse(buildSourceMetricsRows(leads), { columns: [...SOURCE_METRICS_COLUMNS] }), "utf8");
}
