import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { validatePorcelainLeadResult } from "../lib/porcelain/validation.ts";
import { ACTION_QUEUE_COLUMNS, GOOGLE_SHEETS_TABS, HUMAN_REVIEW_COLUMNS } from "../src/config/schema.ts";
import { parseQueryPackText } from "../src/discovery/queryPacks.ts";
import { dedupeSeeds, createSeedId } from "../src/discovery/dedupeSeeds.ts";
import { discoverPipeline } from "../src/pipeline/run.ts";
import { enrichRow } from "../src/pipeline/enrich.ts";
import { buildActionQueueRows } from "../src/sinks/actionQueue.ts";
import { buildSourceMetricsRows } from "../src/sinks/sourceMetrics.ts";
import { initialiseSheets, type SheetsClient } from "../src/google-sheets/sheetsClient.ts";
import { pullHumanReviewsFromSheets, pushLeadsToSheets } from "../src/sinks/googleSheets.ts";

class MockSheetsClient implements SheetsClient {
  tabs = new Map<string, Record<string, unknown>[]>();
  headers = new Map<string, readonly string[]>();

  async ensureSheet(tabName: string, headers: readonly string[]): Promise<void> {
    this.headers.set(tabName, headers);
    if (!this.tabs.has(tabName)) this.tabs.set(tabName, []);
  }

  async getRows(tabName: string): Promise<Record<string, string>[]> {
    return (this.tabs.get(tabName) ?? []).map((row) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(row)) next[key] = String(value ?? "");
      return next;
    });
  }

  async setRows(tabName: string, headers: readonly string[], rows: Record<string, unknown>[]): Promise<void> {
    this.headers.set(tabName, headers);
    this.tabs.set(tabName, rows);
  }
}

class StrictSheetsClient extends MockSheetsClient {
  async getRows(tabName: string): Promise<Record<string, string>[]> {
    if (!this.headers.has(tabName)) throw new Error(`Missing sheet before read: ${tabName}`);
    return super.getRows(tabName);
  }

  async setRows(tabName: string, headers: readonly string[], rows: Record<string, unknown>[]): Promise<void> {
    if (!this.headers.has(tabName)) throw new Error(`Missing sheet before write: ${tabName}`);
    return super.setRows(tabName, headers, rows);
  }
}

async function tempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-discovery-test-"));
}

test("query pack parser accepts string/object queries and applies defaults", () => {
  const pack = parseQueryPackText(`
id: mixed_pack
description: Mixed query pack
default_source_type: search_discovery
default_country: United Kingdom
per_query_limit: 25
queries:
  - UK retailer Marketplace A Marketplace B Owned store
  - query: site:marketplace_a.com/seller UK catalog
    source_type: marketplace_a_power_seller
    limit: 50
`);

  assert.equal(pack.id, "mixed_pack");
  assert.equal(pack.queries[0].query, "UK retailer Marketplace A Marketplace B Owned store");
  assert.equal(pack.queries[0].source_type, "search_discovery");
  assert.equal(pack.queries[0].country, "United Kingdom");
  assert.equal(pack.queries[0].limit, 25);
  assert.equal(pack.queries[1].source_type, "marketplace_a_power_seller");
  assert.equal(pack.queries[1].limit, 50);
});

test("discover pipeline writes seed JSONL with stable seed ids", async () => {
  const dir = await tempDir();
  const output = path.join(dir, "discovered-seeds.jsonl");

  const result = await discoverPipeline({
    query: "UK retailer Marketplace A Marketplace B Owned store",
    limit: 2,
    output,
    provider: "command",
    model: "command",
    command: "node test-fixtures/mock-discovery-provider.cjs",
    seedBatchId: "seed-batch-test",
  });

  assert.equal(result.seeds.length, 2);
  assert.equal(fs.existsSync(output), true);
  assert.equal(result.seeds[0].seed_id, createSeedId(result.seeds[0]));
  assert.equal(result.seeds[0].seed_batch_id, "seed-batch-test");
});

test("discover pipeline command timeout can be configured from env", async () => {
  const dir = await tempDir();
  const output = path.join(dir, "discovered-seeds.jsonl");
  const previous = process.env.PORCELAIN_PROVIDER_TIMEOUT_MS;
  process.env.PORCELAIN_PROVIDER_TIMEOUT_MS = "50";

  try {
    await assert.rejects(
      () => discoverPipeline({
        query: "UK retailer Marketplace A Marketplace B Owned store",
        limit: 1,
        output,
        provider: "command",
        model: "command",
        command: "node test-fixtures/slow-discovery-provider.cjs",
        seedBatchId: "seed-batch-timeout-test",
      }),
      /timed out|timeout/i
    );
  } finally {
    if (previous === undefined) {
      delete process.env.PORCELAIN_PROVIDER_TIMEOUT_MS;
    } else {
      process.env.PORCELAIN_PROVIDER_TIMEOUT_MS = previous;
    }
  }
});

test("seed dedupe collapses duplicate domain, Marketplace A, Marketplace B, and seed ids", () => {
  const seeds = dedupeSeeds([
    { seed_id: "same", source_type: "manual_seed", name: "A", website_url: "https://www.example.test" },
    { seed_id: "same", source_type: "manual_seed", name: "A copy", website_url: "https://example.test/about" },
    { source_type: "manual_seed", name: "Marketplace A", marketplace_a_url: "https://www.marketplace_a.com/seller/same/profile" },
    { source_type: "manual_seed", name: "Marketplace A copy", marketplace_a_url: "https://marketplace_a.com/seller/same/profile" },
    { source_type: "manual_seed", name: "Marketplace B", marketplace_b_url: "https://www.marketplace_b.co.uk/str/same-store" },
    { source_type: "manual_seed", name: "Marketplace B copy", marketplace_b_url: "https://www.marketplace_b.co.uk/str/same-store" },
  ]);

  assert.equal(seeds.length, 3);
});

test("priority model retains Owned store wedge without Marketplace B and parks weak Marketplace A-only leads", async () => {
  const ownedStoreWedge = await enrichRow({
    name: "Owned Store Wedge",
    marketplace_a_url: "https://www.marketplace_a.com/seller/wedge/profile",
    owned_store_url: "https://wedge.example",
    source_type: "owned_store_retailer",
    source_quality_1_to_5: "4",
    source_url: "https://source.example/wedge",
    source_query: "UK retailer Owned store Marketplace A",
    source_reason: "Search result showed Marketplace A and Owned store.",
  }, { provider: "command", model: "command", command: "node test-fixtures/mock-owned-store-wedge-provider.cjs", runId: "priority-test" });
  const marketplaceAOnly = await enrichRow({
    name: "Marketplace A Only",
    marketplace_a_url: "https://www.marketplace_a.com/seller/only/profile",
    source_type: "marketplace_a_power_seller",
    source_quality_1_to_5: "2",
    source_url: "https://source.example/only",
  }, { provider: "command", model: "command", command: "node test-fixtures/mock-marketplace-a-only-provider.cjs", runId: "priority-test" });

  assert.equal(ownedStoreWedge.channel_archetype, "marketplace_a_owned_store_only");
  assert.notEqual(ownedStoreWedge.priority_bucket, "P5");
  assert.match(ownedStoreWedge.why_ranked_here ?? "", /Marketplace A.*Owned store/i);
  assert.equal(marketplaceAOnly.channel_archetype, "marketplace_a_only_power_seller");
  assert.equal(marketplaceAOnly.priority_bucket, "P5");
  assert.equal(marketplaceAOnly.recommended_next_action, "ignore");
});

test("P1 requires evidence quality 4 and do-not-contact rows score zero", () => {
  const strong = validatePorcelainLeadResult({
    name: "Strong",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    fit_score_1_to_10: 10,
    source_type: "warm_network",
    source_quality_1_to_5: 5,
    channel_evidence: "Marketplace A, Marketplace B and Owned store evidence.",
    research_sources: [{ url: "https://example.test", reason: "Source" }],
    contact_form_url: "https://example.test/contact",
  });
  const weakEvidence = validatePorcelainLeadResult({ ...strong, evidence_quality_1_to_5: 3 });
  const blocked = validatePorcelainLeadResult({ ...strong, do_not_contact_reason: "Manual suppression" });

  assert.equal(strong.priority_bucket, "P1");
  assert.notEqual(weakEvidence.priority_bucket, "P1");
  assert.equal(blocked.priority_score_1_to_100, 0);
  assert.equal(blocked.priority_bucket, "P5");
});

test("commercial readiness influences priority beyond channel overlap", () => {
  const base = {
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    fit_score_1_to_10: 7,
    source_type: "search_discovery",
    source_quality_1_to_5: 3,
    channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
    research_sources: [{ url: "https://source.test/lead", reason: "Public source" }],
    contact_form_url: "https://lead.test/contact",
  };
  const commerciallyReady = validatePorcelainLeadResult({
    ...base,
    name: "Commercially Ready",
    commercial_readiness_score_1_to_5: 5,
    willingness_to_pay_signal_1_to_5: 5,
    urgency_signal_1_to_5: 4,
    manual_workload_signal_1_to_5: 5,
    ability_to_pay_signal_1_to_5: 4,
    inventory_complexity_score_1_to_5: 5,
    commercial_signal_evidence: "Large active product catalog and public multi-channel inventory work.",
  });
  const channelOnly = validatePorcelainLeadResult({
    ...base,
    name: "Channel Only",
    commercial_readiness_score_1_to_5: 1,
    willingness_to_pay_signal_1_to_5: 1,
    urgency_signal_1_to_5: 1,
    manual_workload_signal_1_to_5: 1,
    ability_to_pay_signal_1_to_5: 1,
    inventory_complexity_score_1_to_5: 2,
    commercial_signal_evidence: "Channels exist but no buying-readiness signal was found.",
  });

  assert.equal(commerciallyReady.priority_score_1_to_100! > channelOnly.priority_score_1_to_100! + 15, true);
  assert.match(commerciallyReady.why_ranked_here ?? "", /commercial readiness/i);
  assert.notEqual(channelOnly.priority_bucket, "P1");
});

test("Action Queue is sorted by priority and Source Metrics counts source yield", () => {
  const leads = [
    validatePorcelainLeadResult({ lead_id: "p2", name: "P2", source_type: "search_discovery", source_url: "https://source.test/p2", seed_batch_id: "b1", fit_score_1_to_10: 6, contact_form_url: "https://p2.test/contact" }),
    validatePorcelainLeadResult({ lead_id: "p1", name: "P1", source_type: "warm_network", source_url: "https://source.test/p1", seed_batch_id: "b1", fit_score_1_to_10: 9, has_marketplace_a: true, has_marketplace_b: true, has_owned_storefront: true, channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.", public_email: "info@p1.test", contact_source_url: "https://p1.test/contact", research_sources: [{ url: "https://source.test/p1", reason: "Warm intro source" }] }),
    validatePorcelainLeadResult({ lead_id: "p5", name: "P5", priority_bucket: "P5", priority_score_1_to_100: 0, source_type: "marketplace_a_power_seller", seed_batch_id: "b2", fit_score_1_to_10: 2 }),
  ];
  const queue = buildActionQueueRows(leads);
  const metrics = buildSourceMetricsRows(leads);

  assert.deepEqual(queue.map((row) => row.name), ["P1", "P2"]);
  assert.equal(metrics.find((row) => row.seed_batch_id === "b1" && row.source_type === "warm_network")?.p1_count, 1);
  assert.equal(metrics.find((row) => row.seed_batch_id === "b1" && row.source_type === "search_discovery")?.p2_count, 1);
});

test("Action Queue exposes sparse review fields instead of a lead dossier", () => {
  const [row] = buildActionQueueRows([
    validatePorcelainLeadResult({
      lead_id: "p1",
      name: "P1",
      has_marketplace_a: true,
      has_marketplace_b: true,
      has_owned_storefront: true,
      channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
      public_email: "info@p1.test",
      contact_form_url: "https://p1.test/contact",
      contact_source_url: "https://p1.test/contact",
      research_sources: [{ url: "https://source.test/p1", reason: "Warm intro source" }],
      fit_score_1_to_10: 10,
      why_ranked_here: "Ranked highly because Marketplace A, Marketplace B, and owned storefront overlap is present. Priority score 97. Long supporting detail belongs in the lead pack rather than the first review surface.",
      best_angle: "one_inventory_across_online_channels",
    }),
  ]);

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
  assert.deepEqual(Object.keys(row), [...ACTION_QUEUE_COLUMNS]);
  assert.equal(row.contact_route, "email: info@p1.test");
  assert.match(String(row.evidence), /Marketplace A: evidence in source/i);
  assert.match(String(row.evidence), /Marketplace B: evidence in source/i);
  assert.match(String(row.evidence), /Owned store: evidence in source/i);
  assert.match(String(row.evidence), /Source: https:\/\/source\.test\/p1 - Warm intro source/i);
  assert.equal(row.lead_status, "New");
  assert.equal(String(row.why_this_lead).includes("Priority score"), false);
  assert.equal(row.why_this_lead, "Marketplace A + Marketplace B + owned storefront overlap.");
  assert.equal(String(row.why_this_lead).length <= 100, true);
  assert.equal("best_angle" in row, false);
  assert.equal("seller_type" in row, false);
  assert.equal("channel_archetype" in row, false);
  assert.equal("priority" in row, false);
  assert.equal("priority_score_1_to_100" in row, false);
  assert.equal("rank_in_action_queue" in row, false);
  assert.equal("recommended_next_action" in row, false);
  assert.equal(Object.keys(row).at(-1), "lead_id");
});

test("Action Queue evidence explains channel and pain claims with source links", () => {
  const [row] = buildActionQueueRows([
    validatePorcelainLeadResult({
      lead_id: "pain",
      name: "Pain Lead",
      source_type: "pain_signal",
      source_url: "https://forum.example/thread",
      has_marketplace_a: true,
      has_marketplace_b: true,
      has_owned_storefront: true,
      marketplace_a_url: "https://www.marketplace_a.com/seller/pain/profile",
      marketplace_b_url: "https://www.marketplace_b.co.uk/str/pain",
      owned_store_url: "https://pain.example",
      channel_evidence: "Public thread says Marketplace A and Marketplace B stock drift against the shop catalogue.",
      commercial_signal_evidence: "Asked for help syncing Marketplace A, Marketplace B, and website stock.",
      research_sources: [{ url: "https://forum.example/thread", reason: "Public sync pain statement" }],
      pain_signals: ["multi_channel_stock_drift"],
      fit_score_1_to_10: 9,
      contact_form_url: "https://pain.example/contact",
    }),
  ]);

  assert.match(String(row.evidence), /Marketplace A: https:\/\/www\.marketplace_a\.com\/seller\/pain\/profile/);
  assert.match(String(row.evidence), /Marketplace B: https:\/\/www\.marketplace_b\.co\.uk\/str\/pain/);
  assert.match(String(row.evidence), /Owned store: https:\/\/pain\.example/);
  assert.match(String(row.evidence), /Claim: Asked for help syncing Marketplace A, Marketplace B, and website stock/);
  assert.match(String(row.evidence), /Source: https:\/\/forum\.example\/thread - Public sync pain statement/);
});

test("Action Queue labels phone-only contact routes distinctly", () => {
  const [row] = buildActionQueueRows([
    validatePorcelainLeadResult({
      lead_id: "phone-route",
      name: "Phone Route",
      has_marketplace_a: true,
      has_marketplace_b: true,
      channel_evidence: "Marketplace A and Marketplace B evidence.",
      contact_form_url: "tel:+441234567890",
      contact_type: "public_shop_phone_only",
      contact_source_url: "https://source.test/phone-route",
      fit_score_1_to_10: 8,
    }),
  ]);

  assert.equal(row.contact_route, "phone/listing: tel:+441234567890");
});

test("Google Sheets init/push includes Action Queue and Source Metrics and preserves generic reviewer notes", async () => {
  const client = new MockSheetsClient();
  await initialiseSheets(client);

  assert.equal(GOOGLE_SHEETS_TABS.includes("Action Queue"), true);
  assert.equal(GOOGLE_SHEETS_TABS.includes("Source Metrics"), true);
  assert.equal(HUMAN_REVIEW_COLUMNS.includes("reviewer_notes"), true);
  assert.equal(HUMAN_REVIEW_COLUMNS.includes("remo_notes" as never), false);
  assert.equal(HUMAN_REVIEW_COLUMNS.includes("rebekah_notes" as never), false);

  client.tabs.set("Action Queue", [{ lead_id: "same", reviewer_notes: "newer queue note", lead_status: "ready_for_review" }]);
  client.tabs.set("All Leads", [{ lead_id: "same", reviewer_notes: "old note", operator_notes: "keep", review_status: "ready" }]);
  await pushLeadsToSheets(client, [validatePorcelainLeadResult({
    lead_id: "same",
    name: "Lead",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
    research_sources: [{ url: "https://source.example/same", reason: "Public source" }],
    contact_form_url: "https://same.example/contact",
    fit_score_1_to_10: 10,
    source_type: "warm_network",
    source_quality_1_to_5: 5,
    seed_batch_id: "batch",
  })]);

  const allLead = (await client.getRows("All Leads"))[0];
  const actionLead = (await client.getRows("Action Queue"))[0];
  assert.equal(allLead.operator_notes, "keep");
  assert.equal("remo_notes" in allLead, false);
  assert.equal("rebekah_notes" in allLead, false);
  assert.equal(actionLead.name, "Lead");
  assert.equal(client.headers.get("Action Queue")?.includes("lead_status"), true);
  assert.equal(actionLead.lead_status, "Ready for review");
  assert.equal((await client.getRows("Source Metrics")).length, 1);

  const [review] = await pullHumanReviewsFromSheets(client);
  assert.equal(review.reviewer_notes, "newer queue note");
  assert.equal(review.review_status, "ready");
  assert.equal(review.lead_status, "ready_for_review");
});

test("Google Sheets push creates required tabs before reading or writing rows", async () => {
  const client = new StrictSheetsClient();
  await pushLeadsToSheets(client, [validatePorcelainLeadResult({
    lead_id: "fresh",
    name: "Fresh Lead",
    source_type: "warm_network",
    seed_batch_id: "fresh-batch",
    fit_score_1_to_10: 8,
  })]);

  assert.equal(client.headers.has("All Leads"), true);
  assert.equal(client.headers.has("Action Queue"), true);
  assert.equal(client.headers.has("Source Metrics"), true);
  assert.equal((await client.getRows("Action Queue")).length, 1);
  assert.equal((await client.getRows("Source Metrics")).length, 1);
});
