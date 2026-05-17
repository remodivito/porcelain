import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { validatePorcelainLeadResult } from "../../lib/porcelain/validation.ts";
import { createGoogleSheetsClient, type SheetsClient } from "../google-sheets/sheetsClient.ts";
import { readJsonlFile } from "../sinks/jsonl.ts";

export interface AnalyzeOutcomesGoalOptions {
  source?: string;
  since?: string;
  outputDir: string;
  sheetId?: string;
  sheetClient?: SheetsClient;
}

export interface AnalyzeOutcomesSummary {
  since: string;
  total_reviewed: number;
  status_counts: Record<string, number>;
  source_type_counts: Record<string, number>;
}

export interface AnalyzeOutcomesGoalResult {
  summary: AnalyzeOutcomesSummary;
  outputs: {
    json: string;
    markdown: string;
  };
}

async function readOutcomeLeads(options: AnalyzeOutcomesGoalOptions): Promise<PorcelainLead[]> {
  if (options.source) return readJsonlFile(options.source);
  const client = options.sheetClient ?? await createGoogleSheetsClient(options.sheetId);
  return (await client.getRows("All Leads")).map((row) => validatePorcelainLeadResult(row));
}

function increment(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

export async function analyzeOutcomesGoal(options: AnalyzeOutcomesGoalOptions): Promise<AnalyzeOutcomesGoalResult> {
  const leads = await readOutcomeLeads(options);
  const summary: AnalyzeOutcomesSummary = {
    since: options.since ?? "all",
    total_reviewed: leads.length,
    status_counts: {},
    source_type_counts: {},
  };

  for (const lead of leads) {
    increment(summary.status_counts, String(lead.lead_status || lead.review_status || "unknown"));
    increment(summary.source_type_counts, String(lead.source_type || "unknown"));
  }

  await fs.mkdir(options.outputDir, { recursive: true });
  const json = path.join(options.outputDir, "outcomes-summary.json");
  const markdown = path.join(options.outputDir, "outcomes-summary.md");
  await fs.writeFile(json, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await fs.writeFile(markdown, [
    "# Outcome Summary",
    "",
    `Since: ${summary.since}`,
    `Total reviewed: ${summary.total_reviewed}`,
    "",
    "## Status Counts",
    ...Object.entries(summary.status_counts).map(([status, count]) => `- ${status}: ${count}`),
    "",
    "## Source Type Counts",
    ...Object.entries(summary.source_type_counts).map(([sourceType, count]) => `- ${sourceType}: ${count}`),
    "",
  ].join("\n"), "utf8");

  return { summary, outputs: { json, markdown } };
}
