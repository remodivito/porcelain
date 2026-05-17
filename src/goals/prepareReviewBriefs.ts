import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { readJsonlFile } from "../sinks/jsonl.ts";

export interface PrepareReviewBriefsGoalOptions {
  count: number;
  source: string;
  outputDir: string;
}

export interface PrepareReviewBriefsGoalResult {
  created: string[];
}

const BUCKET_ORDER = new Map([["P1", 1], ["P2", 2], ["P3", 3], ["P4", 4], ["P5", 5]]);

function sortLeads(a: PorcelainLead, b: PorcelainLead): number {
  return (BUCKET_ORDER.get(String(a.priority_bucket ?? "")) ?? 99) - (BUCKET_ORDER.get(String(b.priority_bucket ?? "")) ?? 99) ||
    Number(b.priority_score_1_to_100 ?? 0) - Number(a.priority_score_1_to_100 ?? 0);
}

function briefId(lead: PorcelainLead): string {
  return String(lead.lead_id || lead.name || "prospect").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

function warning(lead: PorcelainLead): string {
  return Number(lead.evidence_quality_1_to_5 ?? 0) < 4 ? "WARNING: Evidence quality is below 4. Verify the sources before acting on this ranking.\n\n" : "";
}

function sourceLines(lead: PorcelainLead): string {
  const sources = lead.research_sources ?? [];
  return sources.length === 0
    ? "- No research sources recorded yet."
    : sources.map((source) => `- ${source.url} - ${source.reason}${source.snippet ? ` - ${source.snippet}` : ""}`).join("\n");
}

async function writeReviewBrief(lead: PorcelainLead, dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const leadName = lead.name ?? lead.lead_id ?? "Prospect";
  await fs.writeFile(path.join(dir, "brief.md"), `${warning(lead)}# ${leadName}

Priority: ${lead.priority_bucket ?? ""} ${lead.priority_score_1_to_100 ?? ""}

Fit score: ${lead.fit_score_1_to_10 ?? ""}

Evidence quality: ${lead.evidence_quality_1_to_5 ?? ""}

Status: ${lead.lead_status ?? "new"}
`, "utf8");
  await fs.writeFile(path.join(dir, "evidence.md"), `# Evidence

${sourceLines(lead)}

Channel evidence: ${lead.channel_evidence ?? ""}

Commercial signal evidence: ${lead.commercial_signal_evidence ?? ""}
`, "utf8");
  await fs.writeFile(path.join(dir, "ranking-rationale.md"), `# Ranking Rationale

Why ranked here: ${lead.why_ranked_here ?? ""}

Best angle: ${lead.best_angle ?? ""}

Recommended review action: ${lead.recommended_next_action ?? "verify_evidence"}
`, "utf8");
  await fs.writeFile(path.join(dir, "verification-notes.md"), `# Verification Notes

- Source URLs still load.
- Evidence supports the ranking rationale.
- Public route is visible in source evidence.
- Review status, reviewer notes, and suppression reason are recorded in the review surface.
- Prospect remains parked if evidence is weak or stale.
`, "utf8");
}

export async function prepareReviewBriefsGoal(options: PrepareReviewBriefsGoalOptions): Promise<PrepareReviewBriefsGoalResult> {
  const leads = (await readJsonlFile(options.source))
    .filter((lead) => ["P1", "P2"].includes(String(lead.priority_bucket ?? "")))
    .sort(sortLeads)
    .slice(0, options.count);

  const created: string[] = [];
  for (const lead of leads) {
    const dir = path.join(options.outputDir, briefId(lead));
    await writeReviewBrief(lead, dir);
    created.push(dir);
  }
  return { created };
}
