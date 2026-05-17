import fs from "node:fs/promises";
import path from "node:path";

import type { ModelId, Provider } from "../../lib/types.ts";
import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { ACTION_QUEUE_COLUMNS, ALL_LEAD_COLUMNS, GOOGLE_SHEETS_TABS } from "../config/schema.ts";
import { createGoogleSheetsClient, type SheetsClient } from "../google-sheets/sheetsClient.ts";
import { runPipeline } from "../pipeline/run.ts";
import { writeJsonlFile } from "../sinks/jsonl.ts";
import { pushLeadsToSheets } from "../sinks/googleSheets.ts";

export type EnrichExistingMode = "all" | "missing-commercial";

export interface EnrichExistingGoalOptions {
  mode?: EnrichExistingMode;
  sink?: "google-sheets" | "none";
  outputDir: string;
  provider: Provider;
  model: ModelId;
  command?: string;
  sheetId?: string;
  sheetClient?: SheetsClient;
  limit?: number;
  dryRun?: boolean;
}

export interface EnrichExistingGoalSummary {
  goal_status: "success" | "partial" | "failed";
  mode: EnrichExistingMode;
  sheet_rows_count: number;
  selected_count: number;
  skipped_count: number;
  enriched_count: number;
  pushed_to_google_sheets: boolean;
  pushed_sheet_tabs: string[];
  sheet_id: string;
  reranked_action_queue: boolean;
  safe_to_push_to_sheets: boolean;
  human_action_required: boolean;
  errors: string[];
}

export interface EnrichExistingGoalResult {
  runId: string;
  leads: PorcelainLead[];
  summary: EnrichExistingGoalSummary;
  outputs: {
    inputJsonl: string;
    enrichedJsonl: string;
    enrichedXlsx: string;
    actionQueueCsv: string;
    sourceMetricsCsv: string;
    summaryJson: string;
    summaryMarkdown: string;
  };
}

function runId(): string {
  return `porcelain-enrich-existing-${new Date().toISOString().replace(/[:.]/g, "-")}`;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function hasCommercialEnrichment(row: Record<string, unknown>): boolean {
  return Boolean(
    text(row.commercial_readiness_score_1_to_5) &&
      text(row.willingness_to_pay_signal_1_to_5) &&
      text(row.urgency_signal_1_to_5) &&
      text(row.manual_workload_signal_1_to_5) &&
      text(row.ability_to_pay_signal_1_to_5) &&
      text(row.inventory_complexity_score_1_to_5) &&
      text(row.commercial_signal_evidence)
  );
}

function isMeaningfulLeadRow(row: Record<string, unknown>): boolean {
  return Boolean(text(row.lead_id) || text(row.name) || text(row.website_url) || text(row.marketplace_a_url));
}

function selectRows(rows: Record<string, string>[], mode: EnrichExistingMode, limit?: number): Record<string, string>[] {
  const selected = rows
    .filter(isMeaningfulLeadRow)
    .filter((row) => mode === "all" || !hasCommercialEnrichment(row));
  return limit && limit > 0 ? selected.slice(0, limit) : selected;
}

async function writeSummaryFiles(runDir: string, summary: EnrichExistingGoalSummary): Promise<{ json: string; markdown: string }> {
  const json = path.join(runDir, "goal-summary.json");
  const markdown = path.join(runDir, "goal-summary.md");
  await fs.writeFile(json, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await fs.writeFile(markdown, [
    "# Porcelain Enrich Existing Summary",
    "",
    `Goal status: ${summary.goal_status}`,
    `Mode: ${summary.mode}`,
    `Sheet rows: ${summary.sheet_rows_count}`,
    `Selected rows: ${summary.selected_count}`,
    `Skipped rows: ${summary.skipped_count}`,
    `Enriched rows: ${summary.enriched_count}`,
    `Pushed to Google Sheets: ${summary.pushed_to_google_sheets ? "yes" : "no"}`,
    `Reranked Action Queue: ${summary.reranked_action_queue ? "yes" : "no"}`,
    "",
    summary.errors.length > 0 ? "## Errors" : "## Errors",
    ...(summary.errors.length > 0 ? summary.errors.map((error) => `- ${error}`) : ["None"]),
    "",
  ].join("\n"), "utf8");
  return { json, markdown };
}

export async function enrichExistingGoal(options: EnrichExistingGoalOptions): Promise<EnrichExistingGoalResult> {
  const mode = options.mode ?? "all";
  const selectedSink = options.sink ?? "google-sheets";
  const id = runId();
  const runDir = path.join(options.outputDir, id);
  await fs.mkdir(runDir, { recursive: true });

  const client = options.sheetClient ?? await createGoogleSheetsClient(options.sheetId);
  await client.ensureSheet("All Leads", ALL_LEAD_COLUMNS);
  await client.ensureSheet("Action Queue", ACTION_QUEUE_COLUMNS);
  const sheetRows = await client.getRows("All Leads");
  const selectedRows = selectRows(sheetRows, mode, options.limit);
  const inputJsonl = path.join(runDir, "existing-leads.input.jsonl");
  await writeJsonlFile(inputJsonl, selectedRows);

  const result = await runPipeline({
    input: inputJsonl,
    outputDir: runDir,
    formats: ["jsonl", "csv", "html", "xlsx"],
    provider: options.provider,
    model: options.model,
    command: options.command,
    dryRun: options.dryRun,
    runId: id,
  });

  let pushedSheetTabs: string[] = [];
  if (selectedSink === "google-sheets") {
    await pushLeadsToSheets(client, result.leads);
    pushedSheetTabs = [...GOOGLE_SHEETS_TABS];
  }

  const errors = result.leads.flatMap((lead) => lead.errors ?? []);
  const summary: EnrichExistingGoalSummary = {
    goal_status: errors.length > 0 ? "partial" : "success",
    mode,
    sheet_rows_count: sheetRows.length,
    selected_count: selectedRows.length,
    skipped_count: Math.max(0, sheetRows.filter(isMeaningfulLeadRow).length - selectedRows.length),
    enriched_count: result.leads.length,
    pushed_to_google_sheets: selectedSink === "google-sheets",
    pushed_sheet_tabs: pushedSheetTabs,
    sheet_id: options.sheetId ?? process.env.GOOGLE_SHEET_ID ?? "",
    reranked_action_queue: selectedSink === "google-sheets",
    safe_to_push_to_sheets: result.leads.every((lead) => !String(lead.do_not_contact_reason ?? "").includes("enrichment error")),
    human_action_required: errors.length > 0,
    errors,
  };
  const summaryOutputs = await writeSummaryFiles(runDir, summary);

  return {
    runId: id,
    leads: result.leads,
    summary,
    outputs: {
      inputJsonl,
      enrichedJsonl: result.outputs.jsonl,
      enrichedXlsx: result.outputs.xlsx,
      actionQueueCsv: result.outputs.actionQueue,
      sourceMetricsCsv: result.outputs.sourceMetrics,
      summaryJson: summaryOutputs.json,
      summaryMarkdown: summaryOutputs.markdown,
    },
  };
}
