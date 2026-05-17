import fs from "node:fs/promises";
import path from "node:path";

import type { ModelId, ParsedFile, Provider } from "../../lib/types.ts";
import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { createPorcelainLeadId } from "../../lib/porcelain/validation.ts";
import { ACTION_QUEUE_COLUMNS, ALL_LEAD_COLUMNS, GOOGLE_SHEETS_TABS } from "../config/schema.ts";
import { marketplaceUsername, normaliseDomain } from "../discovery/dedupeSeeds.ts";
import { loadQueryPack } from "../discovery/queryPacks.ts";
import type { SeedRecord } from "../discovery/types.ts";
import { createGoogleSheetsClient, type SheetsClient } from "../google-sheets/sheetsClient.ts";
import { discoverPipeline, runPipeline } from "../pipeline/run.ts";
import { writeJsonlFile } from "../sinks/jsonl.ts";
import { pushLeadsToSheets } from "../sinks/googleSheets.ts";
import { buildSourceMetricsRows } from "../sinks/sourceMetrics.ts";
import { writeActionQueueCsv } from "../sinks/actionQueue.ts";
import { writeSourceMetricsCsv } from "../sinks/sourceMetrics.ts";
import { writeXlsxFile } from "../sinks/xlsx.ts";

export interface SeedLeadsGoalOptions {
  count: number;
  strategy?: string;
  sink?: "google-sheets";
  outputDir: string;
  provider: Provider;
  model: ModelId;
  command?: string;
  sheetId?: string;
  sheetClient?: SheetsClient;
  maxIterations?: number;
  dryRun?: boolean;
}

export interface GoalLeadSummary {
  lead_id: string;
  name: string;
  priority_bucket: string;
  priority_score_1_to_100: number;
  why_ranked_here: string;
  recommended_next_action: string;
}

export interface SeedLeadsGoalSummary {
  goal_status: "success" | "partial" | "failed";
  stopping_condition_met: boolean;
  missing_reviewable_count: number;
  requested_reviewable_count: number;
  raw_candidates_count: number;
  deduped_candidates_count: number;
  skipped_existing_count: number;
  enriched_count: number;
  p1_count: number;
  p2_count: number;
  p3_count: number;
  pushed_to_google_sheets: boolean;
  pushed_sheet_tabs: string[];
  sheet_id: string;
  top_source_streams: Record<string, unknown>[];
  top_10_leads: GoalLeadSummary[];
  next_suggested_goal: string;
  recommended_next_command: string;
  safe_to_push_to_sheets: boolean;
  human_action_required: boolean;
  errors: string[];
}

export interface SeedLeadsGoalResult {
  runId: string;
  leads: PorcelainLead[];
  summary: SeedLeadsGoalSummary;
  outputs: {
    enrichedJsonl: string;
    enrichedXlsx: string;
    actionQueueCsv: string;
    sourceMetricsCsv: string;
    summaryJson: string;
    summaryMarkdown: string;
  };
}

function runId(): string {
  return `porcelain-goal-${new Date().toISOString().replace(/[:.]/g, "-")}`;
}

const BUCKET_ORDER = new Map([["P1", 1], ["P2", 2], ["P3", 3], ["P4", 4], ["P5", 5]]);

function queryPackForStrategy(strategy = "balanced"): string {
  const direct = strategy.endsWith(".yaml") ? strategy : "";
  if (direct) return direct;
  const normalized = strategy.replace(/_/g, "-");
  return path.join("query-packs", `${normalized}.yaml`);
}

function isReviewable(lead: PorcelainLead): boolean {
  const status = String(lead.lead_status ?? "new");
  return ["P1", "P2"].includes(String(lead.priority_bucket ?? "")) &&
    Number(lead.evidence_quality_1_to_5 ?? 0) >= 3 &&
    !String(lead.do_not_contact_reason ?? "").trim() &&
    ["new", "needs_evidence_check"].includes(status) &&
    (
      lead.channel_archetype === "marketplace_a_marketplace_b_owned_store" ||
      lead.channel_archetype === "marketplace_a_marketplace_b_only" ||
      lead.channel_archetype === "marketplace_a_owned_store_only" ||
      lead.channel_archetype === "competitor_pain_signal" ||
      Boolean(lead.has_physical_shop && lead.has_owned_storefront && lead.has_marketplace_a)
    );
}

function mergeLeads(existing: PorcelainLead[], next: PorcelainLead[]): PorcelainLead[] {
  const byId = new Map(existing.filter((lead) => lead.lead_id).map((lead) => [lead.lead_id, lead]));
  for (const lead of next) {
    if (lead.lead_id) byId.set(lead.lead_id, lead);
  }
  return Array.from(byId.values());
}

type LeadIdentityRecord = Partial<PorcelainLead & SeedRecord>;

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function hasLeadIdBasis(record: LeadIdentityRecord): boolean {
  return Boolean(
    text(record.name) ||
      text(record.website_url) ||
      text(record.marketplace_a_url) ||
      text(record.marketplace_b_url) ||
      text(record.owned_store_url) ||
      text(record.source) ||
      text(record.source_url)
  );
}

function marketplaceBUsername(value: unknown): string {
  return marketplaceUsername(value, "marketplace_b.co.uk/str/") ||
    marketplaceUsername(value, "marketplace_b.com/str/") ||
    marketplaceUsername(value, "marketplace_b.co.uk/usr/") ||
    marketplaceUsername(value, "marketplace_b.com/usr/");
}

function marketplaceAUsername(value: unknown): string {
  return marketplaceUsername(value, "marketplace_a.com/seller/") ||
    marketplaceUsername(value, "marketplace_a.com/user/");
}

function identityKeys(record: LeadIdentityRecord): string[] {
  const keys = new Set<string>();
  const explicitLeadId = text(record.lead_id);
  if (explicitLeadId) keys.add(`lead:${explicitLeadId}`);

  if (hasLeadIdBasis(record)) {
    keys.add(`lead:${createPorcelainLeadId({
      name: text(record.name),
      website_url: text(record.website_url),
      marketplace_a_url: text(record.marketplace_a_url),
      marketplace_b_url: text(record.marketplace_b_url),
      owned_store_url: text(record.owned_store_url),
      source: text(record.source) || text(record.source_url),
    })}`);
  }

  const domain = normaliseDomain(record.website_url);
  if (domain) keys.add(`domain:${domain}`);
  const marketplace_a = marketplaceAUsername(record.marketplace_a_url);
  if (marketplace_a) keys.add(`marketplace_a:${marketplace_a}`);
  const marketplace_b = marketplaceBUsername(record.marketplace_b_url);
  if (marketplace_b) keys.add(`marketplace_b:${marketplace_b}`);
  const owned_storeDomain = normaliseDomain(record.owned_store_url);
  if (owned_storeDomain) keys.add(`owned_store:${owned_storeDomain}`);

  return Array.from(keys);
}

async function loadExistingSheetIdentityKeys(client: SheetsClient): Promise<Set<string>> {
  await client.ensureSheet("All Leads", ALL_LEAD_COLUMNS);
  await client.ensureSheet("Action Queue", ACTION_QUEUE_COLUMNS);
  const rows = [
    ...await client.getRows("All Leads"),
    ...await client.getRows("Action Queue"),
  ];
  return new Set(rows.flatMap((row) => identityKeys(row)));
}

function isExistingSeed(seed: SeedRecord, existingKeys: Set<string>): boolean {
  return identityKeys(seed).some((key) => existingKeys.has(key));
}

function rememberSeed(seed: SeedRecord, existingKeys: Set<string>): void {
  for (const key of identityKeys(seed)) existingKeys.add(key);
}

async function countJsonlRows(filePath: string): Promise<number> {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return text.split(/\r?\n/).filter((line) => line.trim()).length;
  } catch {
    return 0;
  }
}

function bucketRank(value: unknown): number {
  return BUCKET_ORDER.get(String(value ?? "")) ?? 99;
}

function sortForActionQueue(a: PorcelainLead, b: PorcelainLead): number {
  return Number(b.priority_score_1_to_100 ?? 0) - Number(a.priority_score_1_to_100 ?? 0) ||
    bucketRank(a.priority_bucket) - bucketRank(b.priority_bucket) ||
    Number(b.evidence_quality_1_to_5 ?? 0) - Number(a.evidence_quality_1_to_5 ?? 0) ||
    Number(b.source_quality_1_to_5 ?? 0) - Number(a.source_quality_1_to_5 ?? 0);
}

function leadSummary(lead: PorcelainLead): GoalLeadSummary {
  return {
    lead_id: String(lead.lead_id ?? ""),
    name: String(lead.name ?? ""),
    priority_bucket: String(lead.priority_bucket ?? ""),
    priority_score_1_to_100: Number(lead.priority_score_1_to_100 ?? 0),
    why_ranked_here: String(lead.why_ranked_here ?? ""),
    recommended_next_action: String(lead.recommended_next_action ?? ""),
  };
}

async function writeSummaryFiles(runDir: string, summary: SeedLeadsGoalSummary): Promise<{ json: string; markdown: string }> {
  const json = path.join(runDir, "goal-summary.json");
  const markdown = path.join(runDir, "goal-summary.md");
  await fs.writeFile(json, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await fs.writeFile(markdown, [
    "# Porcelain Goal Summary",
    "",
    `Goal status: ${summary.goal_status}`,
    `Stopping condition met: ${summary.stopping_condition_met ? "yes" : "no"}`,
    `Missing reviewable leads: ${summary.missing_reviewable_count}`,
    `Requested reviewable leads: ${summary.requested_reviewable_count}`,
    `Raw candidates: ${summary.raw_candidates_count}`,
    `Deduped candidates: ${summary.deduped_candidates_count}`,
    `Skipped existing leads: ${summary.skipped_existing_count}`,
    `Enriched leads: ${summary.enriched_count}`,
    `P1 leads: ${summary.p1_count}`,
    `P2 leads: ${summary.p2_count}`,
    `P3 leads: ${summary.p3_count}`,
    `Pushed to Google Sheets: ${summary.pushed_to_google_sheets ? "yes" : "no"}`,
    "",
    "## Top Leads",
    ...summary.top_10_leads.map((lead, index) => `${index + 1}. ${lead.priority_bucket} ${lead.priority_score_1_to_100} - ${lead.name} (${lead.lead_id})`),
    "",
    `Recommended next command: ${summary.recommended_next_command}`,
    "",
  ].join("\n"), "utf8");
  return { json, markdown };
}

export async function seedLeadsGoal(options: SeedLeadsGoalOptions): Promise<SeedLeadsGoalResult> {
  const strategy = options.strategy ?? "balanced";
  const queryPackPath = queryPackForStrategy(strategy);
  const pack = await loadQueryPack(queryPackPath);
  const id = runId();
  const runDir = path.join(options.outputDir, id);
  await fs.mkdir(runDir, { recursive: true });

  const maxIterations = options.maxIterations ?? 4;
  const targetPerIteration = Math.max(options.count, Math.ceil(options.count * (pack.candidate_multiplier || 6)));
  let rawCandidates = 0;
  let dedupedCandidates = 0;
  let skippedExisting = 0;
  let leads: PorcelainLead[] = [];
  const errors: string[] = [];
  const sheetsClient = options.sink === "google-sheets"
    ? options.sheetClient ?? await createGoogleSheetsClient(options.sheetId)
    : undefined;
  const existingIdentityKeys = sheetsClient
    ? await loadExistingSheetIdentityKeys(sheetsClient)
    : new Set<string>();

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const iterationDir = path.join(runDir, `iteration-${iteration}`);
    const discoveredSeeds = path.join(iterationDir, "discovered-seeds.jsonl");
    const discovery = await discoverPipeline({
      queryPack: queryPackPath,
      target: targetPerIteration,
      output: discoveredSeeds,
      provider: options.provider,
      model: options.model,
      command: options.command,
      dryRun: options.dryRun,
      seedBatchId: `${id}-${iteration}`,
    });

    rawCandidates += discovery.seeds.length;
    const newSeeds = discovery.seeds.filter((seed) => !isExistingSeed(seed, existingIdentityKeys));
    skippedExisting += discovery.seeds.length - newSeeds.length;
    newSeeds.forEach((seed) => rememberSeed(seed, existingIdentityKeys));
    await writeJsonlFile(discoveredSeeds, newSeeds);

    if (newSeeds.length === 0) continue;

    const result = await runPipeline({
      input: discoveredSeeds,
      outputDir: iterationDir,
      formats: ["jsonl", "csv", "html"],
      provider: options.provider,
      model: options.model,
      command: options.command,
      dryRun: options.dryRun,
      runId: `${id}-${iteration}`,
    });

    dedupedCandidates += await countJsonlRows(discoveredSeeds);
    leads = mergeLeads(leads, result.leads);
    errors.push(...result.leads.flatMap((lead) => lead.errors ?? []));

    if (leads.filter(isReviewable).length >= options.count) break;
  }

  const enrichedJsonl = path.join(runDir, "prospects.enriched.jsonl");
  const enrichedXlsx = path.join(runDir, "prospects.enriched.xlsx");
  const actionQueueCsv = path.join(runDir, "action-queue.csv");
  const sourceMetricsCsv = path.join(runDir, "source-metrics.csv");
  const workbookSource: ParsedFile = {
    fileName: "prospects.enriched.csv",
    fileType: "csv",
    columns: [],
    rows: leads.map(() => ({})),
    totalRows: leads.length,
  };
  await writeJsonlFile(enrichedJsonl, leads);
  await writeXlsxFile(enrichedXlsx, workbookSource, leads);
  await writeActionQueueCsv(actionQueueCsv, leads);
  await writeSourceMetricsCsv(sourceMetricsCsv, leads);

  let pushedSheetTabs: string[] = [];
  if (options.sink === "google-sheets") {
    const client = sheetsClient ?? await createGoogleSheetsClient(options.sheetId);
    await pushLeadsToSheets(client, leads);
    pushedSheetTabs = [...GOOGLE_SHEETS_TABS];
  }

  const reviewableCount = leads.filter(isReviewable).length;
  const missingReviewableCount = Math.max(0, options.count - reviewableCount);
  const stoppingConditionMet = missingReviewableCount === 0;
  const recommendedNextCommand = `porcelain goal prepare-review-briefs --count ${Math.min(10, Math.max(1, options.count))} --source ${enrichedJsonl} --output-dir review-briefs`;
  const summary: SeedLeadsGoalSummary = {
    goal_status: stoppingConditionMet ? "success" : leads.length > 0 ? "partial" : "failed",
    stopping_condition_met: stoppingConditionMet,
    missing_reviewable_count: missingReviewableCount,
    requested_reviewable_count: options.count,
    raw_candidates_count: rawCandidates,
    deduped_candidates_count: dedupedCandidates,
    skipped_existing_count: skippedExisting,
    enriched_count: leads.length,
    p1_count: leads.filter((lead) => lead.priority_bucket === "P1").length,
    p2_count: leads.filter((lead) => lead.priority_bucket === "P2").length,
    p3_count: leads.filter((lead) => lead.priority_bucket === "P3").length,
    pushed_to_google_sheets: options.sink === "google-sheets",
    pushed_sheet_tabs: pushedSheetTabs,
    sheet_id: options.sheetId ?? process.env.GOOGLE_SHEET_ID ?? "",
    top_source_streams: buildSourceMetricsRows(leads)
      .sort((a, b) => (b.p1_count + b.p2_count) - (a.p1_count + a.p2_count))
      .slice(0, 10)
      .map((row) => ({ ...row })),
    top_10_leads: [...leads].sort(sortForActionQueue).slice(0, 10).map(leadSummary),
    next_suggested_goal: recommendedNextCommand,
    recommended_next_command: stoppingConditionMet ? recommendedNextCommand : `porcelain goal seed-leads --count ${missingReviewableCount} --strategy ${strategy}`,
    safe_to_push_to_sheets: leads.every((lead) => !String(lead.do_not_contact_reason ?? "").includes("enrichment error")),
    human_action_required: !stoppingConditionMet || errors.length > 0,
    errors,
  };
  const summaryOutputs = await writeSummaryFiles(runDir, summary);

  return {
    runId: id,
    leads,
    summary,
    outputs: {
      enrichedJsonl,
      enrichedXlsx,
      actionQueueCsv,
      sourceMetricsCsv,
      summaryJson: summaryOutputs.json,
      summaryMarkdown: summaryOutputs.markdown,
    },
  };
}
