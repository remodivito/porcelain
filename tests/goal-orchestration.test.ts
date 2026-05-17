import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execaCommand } from "execa";

import { serializePorcelainLeadForSheet, validatePorcelainLeadResult } from "../lib/porcelain/validation.ts";
import { ACTION_QUEUE_COLUMNS, GENERATED_COLUMNS, SOURCE_METRICS_COLUMNS } from "../src/config/schema.ts";
import { parseQueryPackText } from "../src/discovery/queryPacks.ts";
import { seedLeadsGoal } from "../src/goals/seedLeads.ts";
import { enrichExistingGoal } from "../src/goals/enrichExisting.ts";
import { prepareReviewBriefsGoal } from "../src/goals/prepareReviewBriefs.ts";
import { analyzeOutcomesGoal } from "../src/goals/analyzeOutcomes.ts";
import type { SheetsClient } from "../src/google-sheets/sheetsClient.ts";
import { buildSourceMetricsRows } from "../src/sinks/sourceMetrics.ts";
import { readJsonlFile, writeJsonlFile } from "../src/sinks/jsonl.ts";

class MockSheetsClient implements SheetsClient {
  tabs = new Map<string, Record<string, unknown>[]>();
  headers = new Map<string, readonly string[]>();

  async ensureSheet(tabName: string, headers: readonly string[]): Promise<void> {
    this.headers.set(tabName, headers);
    if (!this.tabs.has(tabName)) this.tabs.set(tabName, []);
  }

  async getRows(tabName: string): Promise<Record<string, string>[]> {
    return (this.tabs.get(tabName) ?? []).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? "")])));
  }

  async setRows(tabName: string, headers: readonly string[], rows: Record<string, unknown>[]): Promise<void> {
    this.headers.set(tabName, headers);
    this.tabs.set(tabName, rows);
  }
}

async function tempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-goal-test-"));
}

test("manifest query packs exist and include source quality per query", async () => {
  const requiredFiles = [
    "balanced.yaml",
    "competitor-price-watch.yaml",
    "stock-availability.yaml",
    "storefront-comparison.yaml",
  ];

  for (const file of requiredFiles) {
    const fullPath = path.join("query-packs", file);
    assert.equal(fs.existsSync(fullPath), true, `${file} should exist`);
    const pack = parseQueryPackText(await fsp.readFile(fullPath, "utf8"));
    assert.ok(pack.default_target > 0, `${file} should set default_target`);
    assert.ok(pack.candidate_multiplier > 0, `${file} should set candidate_multiplier`);
    assert.ok(pack.dedupe_by?.includes("normalized_domain"), `${file} should define dedupe_by`);
    for (const query of pack.queries) {
      assert.ok(query.source_quality_1_to_5 >= 1 && query.source_quality_1_to_5 <= 5);
    }
  }
});

test("schema uses manifest Action Queue and Source Metrics field names", () => {
  assert.equal(GENERATED_COLUMNS.includes("rank_in_action_queue" as never), true);
  assert.equal(GENERATED_COLUMNS.includes("action_queue_rank" as never), false);
  assert.deepEqual([...ACTION_QUEUE_COLUMNS], [
    "name",
    "why_this_lead",
    "evidence",
    "contact_route",
    "reviewer_notes",
    "operator_notes",
    "lead_status",
    "lead_id",
  ]);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("source_query" as never), true);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("raw_candidates_count" as never), true);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("deduped_candidates_count" as never), true);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("needs_review_count" as never), true);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("ignored_count" as never), true);
  assert.equal(SOURCE_METRICS_COLUMNS.includes("average_priority_score" as never), true);
});

test("Source Metrics groups by seed batch, source type, and source query", () => {
  const leads = [
    validatePorcelainLeadResult({
      lead_id: "same-source-a",
      name: "A",
      seed_id: "seed-a",
      seed_batch_id: "batch",
      source_type: "search_discovery",
      source_query: "query a",
      has_marketplace_a: true,
      has_marketplace_b: true,
      has_owned_storefront: true,
      contact_form_url: "https://a.example/contact",
      research_sources: [{ url: "https://a.example", reason: "source" }],
      channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
      fit_score_1_to_10: 10,
    }),
    validatePorcelainLeadResult({
      lead_id: "same-source-b",
      name: "B",
      seed_id: "seed-b",
      seed_batch_id: "batch",
      source_type: "search_discovery",
      source_query: "query b",
      human_review_required: true,
      do_not_contact_reason: "Bad fit.",
      fit_score_1_to_10: 2,
    }),
  ];

  const rows = buildSourceMetricsRows(leads);

  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.source_query === "query a")?.raw_candidates_count, 1);
  assert.equal(rows.find((row) => row.source_query === "query b")?.ignored_count, 1);
  assert.equal(rows.find((row) => row.source_query === "query b")?.needs_review_count, 1);
});

test("goal seed-leads writes reviewable lead summaries and optional mock Sheets tabs", async () => {
  const dir = await tempDir();
  const result = await seedLeadsGoal({
    count: 2,
    strategy: "competitor-price-watch",
    sink: "google-sheets",
    outputDir: dir,
    provider: "command",
    model: "command",
    command: "node test-fixtures/mock-goal-provider.cjs",
    sheetClient: new MockSheetsClient(),
  });

  assert.equal(result.summary.requested_reviewable_count, 2);
  assert.equal(result.summary.p1_count + result.summary.p2_count >= 2, true);
  assert.equal(result.summary.pushed_to_google_sheets, true);
  assert.ok(result.summary.pushed_sheet_tabs.includes("Action Queue"));
  assert.equal(fs.existsSync(path.join(dir, result.runId, "goal-summary.json")), true);
  assert.equal(fs.existsSync(path.join(dir, result.runId, "goal-summary.md")), true);
  assert.equal((await readJsonlFile(result.outputs.enrichedJsonl)).length >= 2, true);
});

test("goal seed-leads repeats discovery until requested reviewable count or max iterations", async () => {
  const dir = await tempDir();
  const result = await seedLeadsGoal({
    count: 10,
    strategy: "competitor-price-watch",
    outputDir: dir,
    provider: "command",
    model: "command",
    maxIterations: 2,
    dryRun: true,
  });

  assert.equal(result.summary.p1_count + result.summary.p2_count < 10, true);
  assert.equal(result.summary.raw_candidates_count >= 6, true);
  assert.match(await fsp.readFile(result.outputs.summaryMarkdown, "utf8"), /Requested reviewable leads: 10/);
});

test("goal seed-leads skips existing Google Sheets leads before enrichment", async () => {
  const dir = await tempDir();
  const provider = path.join(dir, "duplicate-aware-provider.cjs");
  await fsp.writeFile(provider, `
const seeds = [
  {
    seed_id: "existing-seed",
    lead_id_seed: "existing-seed",
    source_type: "search_discovery",
    source_query: "duplicate test",
    source_url: "https://existing.example/source",
    source_reason: "Existing shop should already be known.",
    source_quality_1_to_5: 5,
    name: "Existing Shop",
    website_url: "https://existing.example",
    marketplace_a_url: "https://www.marketplace_a.com/seller/existing/profile",
    marketplace_b_url: "https://www.marketplace_b.co.uk/str/existing",
    owned_store_url: "https://existing.myowned_store.com",
    country: "United Kingdom",
    city: "London",
    public_quote: "Already known duplicate.",
    notes: "Duplicate seed."
  },
  {
    seed_id: "fresh-seed",
    lead_id_seed: "fresh-seed",
    source_type: "search_discovery",
    source_query: "duplicate test",
    source_url: "https://fresh.example/source",
    source_reason: "Fresh shop should be enriched.",
    source_quality_1_to_5: 5,
    name: "Fresh Shop",
    website_url: "https://fresh.example",
    marketplace_a_url: "https://www.marketplace_a.com/seller/fresh/profile",
    marketplace_b_url: "https://www.marketplace_b.co.uk/str/fresh",
    owned_store_url: "https://fresh.myowned_store.com",
    country: "United Kingdom",
    city: "Leeds",
    public_quote: "Fresh candidate.",
    notes: "Fresh seed."
  }
];

let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { prompt += chunk; });
process.stdin.on("end", () => {
  if (/Return strict JSON array only/i.test(prompt)) {
    process.stdout.write(JSON.stringify(seeds));
    return;
  }
  const match = prompt.match(/Input row:\\s*([\\s\\S]*?)\\n\\nRequired JSON fields:/);
  const row = JSON.parse(match[1]);
  if (row.name === "Existing Shop") {
    process.stderr.write("duplicate seed was enriched");
    process.exit(2);
    return;
  }
  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    has_physical_shop: true,
    channels_detected: ["Marketplace A", "Marketplace B", "Owned store"],
    channel_evidence: "Fresh Shop has Marketplace A, Marketplace B, and Owned store evidence.",
    likely_inventory_scale: "1000+ listings",
    pain_signals: ["multi_channel_stock_drift"],
    fit_score_1_to_10: 10,
    confidence_1_to_5: 5,
    why_they_might_care: "Fresh Shop sells across Marketplace A, Marketplace B, and Owned store.",
    best_angle: "one_inventory_across_online_channels",
    contact_form_url: "https://fresh.example/contact",
    contact_source_url: "https://fresh.example/contact",
    research_sources: [{ url: "https://fresh.example/source", reason: "Public evidence" }]
  }));
});
`, "utf8");

  const existingLead = validatePorcelainLeadResult({
    name: "Existing Shop",
    website_url: "https://existing.example",
    marketplace_a_url: "https://www.marketplace_a.com/seller/existing/profile",
    marketplace_b_url: "https://www.marketplace_b.co.uk/str/existing",
    owned_store_url: "https://existing.myowned_store.com",
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    has_physical_shop: true,
    channel_evidence: "Existing shop has Marketplace A, Marketplace B, and Owned store evidence.",
    fit_score_1_to_10: 10,
    contact_form_url: "https://existing.example/contact",
    research_sources: [{ url: "https://existing.example/source", reason: "Existing evidence" }],
  });
  const client = new MockSheetsClient();
  client.tabs.set("All Leads", [serializePorcelainLeadForSheet(existingLead)]);

  const result = await seedLeadsGoal({
    count: 1,
    strategy: "competitor-price-watch",
    sink: "google-sheets",
    outputDir: dir,
    provider: "command",
    model: "command",
    command: `node "${provider}"`,
    sheetClient: client,
    maxIterations: 1,
  });

  assert.deepEqual(result.leads.map((lead) => lead.name), ["Fresh Shop"]);
  assert.equal(result.summary.raw_candidates_count, 2);
  assert.equal(result.summary.deduped_candidates_count, 1);
  assert.equal(result.summary.skipped_existing_count, 1);
  assert.equal(result.summary.errors.length, 0);
  assert.equal(client.tabs.get("All Leads")?.length, 2);
  assert.equal(client.tabs.get("Action Queue")?.some((row) => row.name === "Fresh Shop"), true);
});

test("goal enrich-existing re-enriches Sheet leads, preserves human columns, and reranks Action Queue", async () => {
  const dir = await tempDir();
  const provider = path.join(dir, "commercial-provider.cjs");
  await fsp.writeFile(provider, `
let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { prompt += chunk; });
process.stdin.on("end", () => {
  const match = prompt.match(/Input row:\\s*([\\s\\S]*?)\\n\\nRequired JSON fields:/);
  const row = JSON.parse(match[1]);
  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    has_physical_shop: true,
    channels_detected: ["Marketplace A", "Marketplace B", "Owned store"],
    channel_evidence: row.name + " has Marketplace A, Marketplace B, and Owned store evidence.",
    likely_inventory_scale: "1000+ listings",
    pain_signals: ["multi_channel_stock_drift", "manual_listing_work"],
    commercial_readiness_score_1_to_5: 5,
    willingness_to_pay_signal_1_to_5: 5,
    urgency_signal_1_to_5: 4,
    manual_workload_signal_1_to_5: 5,
    ability_to_pay_signal_1_to_5: 4,
    inventory_complexity_score_1_to_5: 5,
    commercial_signal_evidence: row.name + " shows public multi-channel inventory workload.",
    fit_score_1_to_10: 10,
    confidence_1_to_5: 5,
    why_they_might_care: "They sell across Marketplace A, Marketplace B, and Owned store.",
    best_angle: "one_inventory_across_online_channels",
    contact_form_url: row.website_url + "/contact",
    contact_source_url: row.website_url + "/contact",
    research_sources: [{ url: row.website_url, reason: "Public shop website" }]
  }));
});
`, "utf8");

  const client = new MockSheetsClient();
  client.tabs.set("All Leads", [
    {
      lead_id: "needs-commercial",
      name: "Needs Commercial",
      website_url: "https://needs-commercial.example",
      has_marketplace_a: "true",
      has_marketplace_b: "true",
      has_owned_storefront: "true",
      fit_score_1_to_10: "6",
      reviewer_notes: "keep reviewer note",
      lead_status: "ready_for_review",
    },
    {
      lead_id: "already-commercial",
      name: "Already Commercial",
      website_url: "https://already-commercial.example",
      commercial_readiness_score_1_to_5: "4",
      willingness_to_pay_signal_1_to_5: "4",
      urgency_signal_1_to_5: "3",
      manual_workload_signal_1_to_5: "4",
      ability_to_pay_signal_1_to_5: "4",
      inventory_complexity_score_1_to_5: "4",
      commercial_signal_evidence: "Existing commercial signal.",
      fit_score_1_to_10: "7",
      operator_notes: "keep operator note",
    },
  ]);
  client.tabs.set("Action Queue", [
    {
      lead_id: "needs-commercial",
      priority: "old",
      recommended_next_action: "old",
      operator_notes: "queue operator note",
      lead_status: "ready_for_review",
    },
  ]);

  const result = await enrichExistingGoal({
    outputDir: dir,
    provider: "command",
    model: "command",
    command: `node "${provider}"`,
    sheetClient: client,
  });

  assert.equal(result.summary.mode, "all");
  assert.equal(result.summary.sheet_rows_count, 2);
  assert.equal(result.summary.selected_count, 2);
  assert.equal(result.summary.enriched_count, 2);
  assert.equal(result.summary.pushed_to_google_sheets, true);
  assert.equal(result.summary.reranked_action_queue, true);
  assert.equal(fs.existsSync(result.outputs.enrichedJsonl), true);
  assert.equal(fs.existsSync(result.outputs.summaryJson), true);

  const allRows = client.tabs.get("All Leads") ?? [];
  const needsCommercial = allRows.find((row) => row.lead_id === "needs-commercial")!;
  assert.equal(needsCommercial.commercial_readiness_score_1_to_5, 5);
  assert.equal(needsCommercial.reviewer_notes, "keep reviewer note");
  assert.equal(needsCommercial.lead_status, "ready_for_review");

  assert.deepEqual(client.headers.get("Action Queue"), ACTION_QUEUE_COLUMNS);
  const actionRows = client.tabs.get("Action Queue") ?? [];
  assert.equal(actionRows.length >= 1, true);
  assert.equal("priority" in actionRows[0], false);
  assert.equal("recommended_next_action" in actionRows[0], false);
  assert.equal("rank_in_action_queue" in actionRows[0], false);
  assert.equal(actionRows.some((row) => row.lead_id === "needs-commercial" && row.operator_notes === "queue operator note"), true);
});

test("goal enrich-existing missing-commercial mode skips already commercial rows", async () => {
  const dir = await tempDir();
  const provider = path.join(dir, "missing-commercial-provider.cjs");
  await fsp.writeFile(provider, `
let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { prompt += chunk; });
process.stdin.on("end", () => {
  const match = prompt.match(/Input row:\\s*([\\s\\S]*?)\\n\\nRequired JSON fields:/);
  const row = JSON.parse(match[1]);
  if (row.name === "Already Commercial") {
    process.stderr.write("already commercial row was enriched");
    process.exit(2);
  }
  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    channel_evidence: "New commercial evidence.",
    commercial_readiness_score_1_to_5: 5,
    willingness_to_pay_signal_1_to_5: 5,
    urgency_signal_1_to_5: 4,
    manual_workload_signal_1_to_5: 5,
    ability_to_pay_signal_1_to_5: 4,
    inventory_complexity_score_1_to_5: 5,
    commercial_signal_evidence: "Fresh commercial signal.",
    fit_score_1_to_10: 10,
    confidence_1_to_5: 5,
    research_sources: [{ url: row.website_url, reason: "Public source" }]
  }));
});
`, "utf8");

  const client = new MockSheetsClient();
  client.tabs.set("All Leads", [
    { lead_id: "needs-commercial", name: "Needs Commercial", website_url: "https://needs.example" },
    {
      lead_id: "already-commercial",
      name: "Already Commercial",
      website_url: "https://already.example",
      commercial_readiness_score_1_to_5: "5",
      willingness_to_pay_signal_1_to_5: "5",
      urgency_signal_1_to_5: "4",
      manual_workload_signal_1_to_5: "5",
      ability_to_pay_signal_1_to_5: "4",
      inventory_complexity_score_1_to_5: "5",
      commercial_signal_evidence: "Already researched.",
    },
  ]);

  const result = await enrichExistingGoal({
    mode: "missing-commercial",
    outputDir: dir,
    provider: "command",
    model: "command",
    command: `node "${provider}"`,
    sheetClient: client,
  });

  assert.equal(result.summary.mode, "missing-commercial");
  assert.equal(result.summary.selected_count, 1);
  assert.deepEqual(result.leads.map((lead) => lead.name), ["Needs Commercial"]);
  assert.equal(result.summary.skipped_count, 1);
});

test("prepare-review-briefs creates evidence review docs", async () => {
  const dir = await tempDir();
  const input = path.join(dir, "prospects.enriched.jsonl");
  const outputDir = path.join(dir, "review-briefs");
  await writeJsonlFile(input, [
    validatePorcelainLeadResult({
      lead_id: "strong-lead",
      name: "Strong Lead",
      has_marketplace_a: true,
      has_marketplace_b: true,
      has_owned_storefront: true,
      source_type: "warm_network",
      source_quality_1_to_5: 5,
      evidence_quality_1_to_5: 5,
      fit_score_1_to_10: 10,
      contact_form_url: "https://strong.example/contact",
      channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
      best_angle: "one_inventory_across_online_channels",
      research_sources: [{ url: "https://strong.example", reason: "evidence" }],
    }),
    validatePorcelainLeadResult({
      lead_id: "weak-lead",
      name: "Weak Lead",
      has_marketplace_a: true,
      has_marketplace_b: true,
      has_owned_storefront: true,
      source_type: "search_discovery",
      source_quality_1_to_5: 5,
      evidence_quality_1_to_5: 3,
      fit_score_1_to_10: 10,
      contact_form_url: "https://weak.example/contact",
      channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
      research_sources: [{ url: "https://weak.example", reason: "weak evidence" }],
    }),
  ]);

  const result = await prepareReviewBriefsGoal({ count: 2, source: input, outputDir });

  assert.equal(result.created.length, 2);
  assert.equal(fs.existsSync(path.join(outputDir, "strong-lead", "brief.md")), true);
  assert.equal(fs.existsSync(path.join(outputDir, "strong-lead", "evidence.md")), true);
  assert.equal(fs.existsSync(path.join(outputDir, "strong-lead", "ranking-rationale.md")), true);
  assert.equal(fs.existsSync(path.join(outputDir, "strong-lead", "verification-notes.md")), true);
  assert.deepEqual(
    fs.readdirSync(path.join(outputDir, "strong-lead")).sort(),
    ["brief.md", "evidence.md", "ranking-rationale.md", "verification-notes.md"]
  );
  assert.match(await fsp.readFile(path.join(outputDir, "weak-lead", "brief.md"), "utf8"), /WARNING: Evidence quality is below 4/);
});

test("analyze-outcomes writes machine and human summaries", async () => {
  const dir = await tempDir();
  const source = path.join(dir, "prospects.enriched.jsonl");
  await writeJsonlFile(source, [
    validatePorcelainLeadResult({ lead_id: "selected", name: "Selected", lead_status: "selected", source_type: "warm_network", priority_bucket: "P1" }),
    validatePorcelainLeadResult({ lead_id: "reviewed", name: "Reviewed", lead_status: "reviewed", source_type: "search_discovery", priority_bucket: "P2" }),
  ]);

  const result = await analyzeOutcomesGoal({ source, since: "7d", outputDir: dir });

  assert.equal(result.summary.total_reviewed, 2);
  assert.equal(result.summary.status_counts.selected, 1);
  assert.equal(fs.existsSync(result.outputs.json), true);
  assert.match(await fsp.readFile(result.outputs.markdown, "utf8"), /selected/);
});

test("analyze-outcomes can read outcomes from a Sheets review surface", async () => {
  const dir = await tempDir();
  const client = new MockSheetsClient();
  client.tabs.set("All Leads", [
    { lead_id: "selected", name: "Selected", lead_status: "selected", source_type: "warm_network" },
    { lead_id: "parked", name: "Parked", lead_status: "parked", source_type: "search_discovery" },
  ]);

  const result = await analyzeOutcomesGoal({ sheetClient: client, since: "7d", outputDir: dir });

  assert.equal(result.summary.total_reviewed, 2);
  assert.equal(result.summary.status_counts.selected, 1);
  assert.equal(result.summary.status_counts.parked, 1);
});

test("CLI exposes manifest goal commands and discover --target alias", async () => {
  const goalHelp = await execaCommand("npm run porcelain -- goal --help", { shell: true });
  assert.match(goalHelp.stdout, /seed-leads/);
  assert.match(goalHelp.stdout, /enrich-existing/);
  assert.match(goalHelp.stdout, /prepare-review-briefs/);
  assert.match(goalHelp.stdout, /analyze-outcomes/);

  const dir = await tempDir();
  const output = path.join(dir, "target-seeds.jsonl");
  await execaCommand(`npm run porcelain -- discover --query "UK retailer competitor price monitoring" --target 1 --output "${output}" --command "node test-fixtures/mock-discovery-provider.cjs"`, { shell: true });
  assert.equal((await readJsonlFile(output)).length, 1);
});
