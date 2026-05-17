import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import ExcelJS from "exceljs";

import { detectChannels } from "../lib/porcelain/channels.ts";
import { detectContactRouteFromHtml, detectMarketplaceAOnlyContactRisk } from "../lib/porcelain/contact.ts";
import { shouldVerifyEmail, evaluateEmailVerification } from "../lib/porcelain/emailVerification.ts";
import { PORCELAIN_EXPORT_COLUMNS, PORCELAIN_HUMAN_REVIEW_KEYS, PORCELAIN_OUTPUT_KEYS } from "../lib/porcelain/types.ts";
import { buildPorcelainPrompt } from "../lib/porcelain/prompt.ts";
import { createPorcelainCsv, createPorcelainWorkbookBuffer, parseTabularBuffer } from "../lib/porcelain/table.ts";
import {
  computeChannelOverlapScore,
  createPorcelainLeadId,
  serializePorcelainLeadForSheet,
  validatePorcelainLeadResult,
} from "../lib/porcelain/validation.ts";
import { callCommandProvider } from "../src/providers/command.ts";
import { enrichRow } from "../src/pipeline/enrich.ts";
import { parseFormats, runPipeline } from "../src/pipeline/run.ts";
import { readJsonlFile, writeJsonlFile } from "../src/sinks/jsonl.ts";
import { renderPorcelainHtmlReport } from "../src/reports/htmlReport.ts";
import { mergeSheetRows, pullHumanReviewsFromSheets, pushLeadsToSheets } from "../src/sinks/googleSheets.ts";
import {
  buildSheetFormatRequests,
  initialiseSheets,
  sheetHeaderLabels,
  type SheetsClient,
} from "../src/google-sheets/sheetsClient.ts";
import { ACTION_QUEUE_COLUMNS, ALL_LEAD_COLUMNS, GENERATED_COLUMNS, GOOGLE_SHEETS_TABS, HUMAN_REVIEW_COLUMNS } from "../src/config/schema.ts";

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

async function tempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-test-"));
}

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  return workbook;
}

function worksheetRows(sheet: ExcelJS.Worksheet): Record<string, unknown>[] {
  const headers = Array.from({ length: sheet.columnCount }, (_, index) => String(sheet.getRow(1).getCell(index + 1).value ?? ""));
  const rows: Record<string, unknown>[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const next: Record<string, unknown> = {};
    let hasValue = false;
    headers.forEach((header, index) => {
      const value = row.getCell(index + 1).value ?? "";
      if (value !== "") hasValue = true;
      next[header] = value;
    });
    if (hasValue) rows.push(next);
  }
  return rows;
}

function fillArgb(cell: ExcelJS.Cell): string | undefined {
  const fill = cell.fill;
  return fill && fill.type === "pattern" ? fill.fgColor?.argb : undefined;
}

test("CSV and XLSX import preserve original columns", async () => {
  const csv = Buffer.from("name,website_url,notes\nExample Retail,https://example.test,UK shop\n");
  const parsedCsv = await parseTabularBuffer(csv, "seed.csv");

  assert.deepEqual(parsedCsv.columns, ["name", "website_url", "notes"]);
  assert.equal(parsedCsv.rows[0].name, "Example Retail");

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Seed");
  sheet.addRow(["name", "marketplace_a_url", "source"]);
  sheet.addRow(["Marketplace A Seller", "https://marketplace_a.com/seller/example", "manual"]);
  const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());
  const parsedXlsx = await parseTabularBuffer(xlsx, "seed.xlsx");

  assert.deepEqual(parsedXlsx.columns, ["name", "marketplace_a_url", "source"]);
  assert.equal(parsedXlsx.rows[0].source, "manual");
});

test("generated and human columns are separated and exported after original columns", () => {
  assert.equal(GENERATED_COLUMNS.includes("lead_id"), true);
  assert.equal(HUMAN_REVIEW_COLUMNS.includes("reviewer_notes"), true);
  assert.equal(HUMAN_REVIEW_COLUMNS.includes("lead_status"), true);
  assert.equal(PORCELAIN_OUTPUT_KEYS.includes("lead_id"), true);
  assert.equal(PORCELAIN_HUMAN_REVIEW_KEYS.includes("do_not_contact_manual"), true);
  assert.equal(PORCELAIN_EXPORT_COLUMNS.some((column) => column.key === "review_status"), true);
  assert.equal(PORCELAIN_OUTPUT_KEYS.includes("channel_overlap_score_0_to_5"), true);
  assert.equal(PORCELAIN_OUTPUT_KEYS.some((key) => /message|draft|script|pitch/i.test(key)), false);
  for (const field of [
    "commercial_readiness_score_1_to_5",
    "willingness_to_pay_signal_1_to_5",
    "urgency_signal_1_to_5",
    "manual_workload_signal_1_to_5",
    "ability_to_pay_signal_1_to_5",
    "inventory_complexity_score_1_to_5",
    "commercial_signal_evidence",
    "disqualification_flags",
  ]) {
    assert.equal(PORCELAIN_OUTPUT_KEYS.includes(field as never), true, field);
  }
});

test("stable lead_id is deterministic and differs for different prospects", () => {
  const lead = {
    name: "Strong Retail",
    website_url: "https://www.strong-retail.example/",
    marketplace_a_url: "https://www.marketplace_a.com/seller/strong/profile",
    marketplace_b_url: "https://www.marketplace_b.co.uk/str/strong-retail",
    owned_store_url: "https://shop.strong-retail.example",
  };

  assert.equal(createPorcelainLeadId(lead), createPorcelainLeadId({ ...lead, name: " Strong Retail " }));
  assert.notEqual(createPorcelainLeadId(lead), createPorcelainLeadId({ ...lead, marketplace_a_url: "https://www.marketplace_a.com/seller/other/profile" }));
  assert.equal(validatePorcelainLeadResult(lead).lead_id, createPorcelainLeadId(lead));
});

test("channel overlap score follows 0-to-5 manifest rules", () => {
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: false }), 0);
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: true }), 1);
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: true, website_url: "https://example.test" }), 2);
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: true, has_marketplace_b: true }), 3);
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: true, has_owned_storefront: true }), 4);
  assert.equal(computeChannelOverlapScore({ has_marketplace_a: true, has_marketplace_b: true, has_owned_storefront: true, website_url: "https://example.test" }), 5);
  assert.equal(validatePorcelainLeadResult({ has_marketplace_a: true, has_marketplace_b: true, has_owned_storefront: true, has_physical_shop: true }).channel_overlap_score_0_to_5, 5);
});

test("channel detection keeps physical storefront evidence", () => {
  const detection = detectChannels({
    website_url: "https://example.test",
    marketplace_a_url: "https://www.marketplace_a.com/seller/example/profile",
    notes: "Retailer with opening hours and an in-store counter.",
  });

  assert.equal(detection.has_physical_shop, true);
  assert.equal(detection.channels_detected.includes("Physical shop"), true);
  assert.match(buildPorcelainPrompt({ name: "Example" }), /commercial_readiness_score_1_to_5/);
  assert.match(buildPorcelainPrompt({ name: "Example" }), /Do not use do_not_contact_reason for ordinary missing evidence/i);
});

test("validation preserves commercial readiness fields and serializes evidence", () => {
  const lead = validatePorcelainLeadResult({
    name: "Commercial Lead",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence.",
    commercial_readiness_score_1_to_5: 5,
    willingness_to_pay_signal_1_to_5: 4,
    urgency_signal_1_to_5: 3,
    manual_workload_signal_1_to_5: 5,
    ability_to_pay_signal_1_to_5: 4,
    inventory_complexity_score_1_to_5: 5,
    commercial_signal_evidence: "Large product catalog across three online sales channels.",
    disqualification_flags: ["low_inventory", "hobby_seller_language"],
    research_sources: [{ url: "https://example.test", reason: "Public source" }],
    fit_score_1_to_10: 8,
  });
  const serialized = serializePorcelainLeadForSheet(lead);

  assert.equal(lead.commercial_readiness_score_1_to_5, 5);
  assert.equal(lead.willingness_to_pay_signal_1_to_5, 4);
  assert.equal(lead.urgency_signal_1_to_5, 3);
  assert.equal(lead.manual_workload_signal_1_to_5, 5);
  assert.equal(lead.ability_to_pay_signal_1_to_5, 4);
  assert.equal(lead.inventory_complexity_score_1_to_5, 5);
  assert.equal(lead.commercial_signal_evidence, "Large product catalog across three online sales channels.");
  assert.deepEqual(lead.disqualification_flags, ["low_inventory", "hobby_seller_language"]);
  assert.equal(serialized.commercial_signal_evidence, "Large product catalog across three online sales channels.");
  assert.equal(serialized.disqualification_flags, "low_inventory, hobby_seller_language");
});

test("validation caps weak rows and blocks marketplace-only contact", () => {
  const weak = validatePorcelainLeadResult({
    seller_type: "specialty_retailer",
    has_marketplace_a: true,
    fit_score_1_to_10: 8,
    confidence_1_to_5: 5,
  });
  assert.equal(weak.human_review_required, true);
  assert.equal(weak.confidence_1_to_5, 2);

  assert.equal(
    detectMarketplaceAOnlyContactRisk({ marketplace_a_url: "https://www.marketplace_a.com/seller/example/profile" }),
    "Only Marketplace A marketplace messaging found; do not use for outreach."
  );
  const marketplace = validatePorcelainLeadResult({
    seller_type: "marketplace_only_seller",
    marketplace_a_url: "https://www.marketplace_a.com/seller/example/profile",
    has_marketplace_a: true,
    research_sources: [{ url: "https://www.marketplace_a.com/seller/example/profile", reason: "Seller profile" }],
  });
  assert.equal(marketplace.email_recommended_action, "do_not_contact");
  assert.equal(marketplace.fit_score_1_to_10! <= 3, true);
});

test("email verification gates by fit score and public source and maps bad statuses", () => {
  assert.equal(shouldVerifyEmail({ fit_score_1_to_10: 7, public_email: "info@example.test", contact_source_url: "https://example.test/contact" }), true);
  assert.equal(shouldVerifyEmail({ fit_score_1_to_10: 6, public_email: "info@example.test", contact_source_url: "https://example.test/contact" }), false);
  assert.equal(shouldVerifyEmail({ fit_score_1_to_10: 8, public_email: "info@example.test", contact_source_url: "" }), false);
  assert.equal(shouldVerifyEmail({ fit_score_1_to_10: 8, public_email: "guessed@example.test", contact_source_url: "", do_not_contact_reason: "" }), false);
  assert.equal(evaluateEmailVerification("bad@example.test", { providerStatus: "mailbox_not_found" }).email_recommended_action, "do_not_contact");
  assert.equal(evaluateEmailVerification("role@example.test", { providerStatus: "catch_all" }).email_recommended_action, "manual_review");
});

test("contact finder accepts visible or mailto public emails only", () => {
  const html = `
    <footer><a href="mailto:orders@example.test">Email orders</a></footer>
    <script>const hidden = "private@example.test";</script>
    <a href="/contact">Contact</a>
  `;
  const route = detectContactRouteFromHtml(html, "https://example.test/about");

  assert.equal(route.public_email, "orders@example.test");
  assert.equal(route.contact_form_url, "https://example.test/contact");
  assert.equal(route.contact_confidence, 5);
});

test("JSONL roundtrip preserves arrays and research sources", async () => {
  const dir = await tempDir();
  const file = path.join(dir, "prospects.enriched.jsonl");
  const lead = validatePorcelainLeadResult({
    name: "Strong",
    has_marketplace_a: true,
    channels_detected: ["Marketplace A", "Marketplace B"],
    pain_signals: ["multi_channel_stock_drift"],
    research_sources: [{ url: "https://example.test", reason: "Source", snippet: "Snippet" }],
  });

  await writeJsonlFile(file, [lead]);
  const [roundtripped] = await readJsonlFile(file);

  assert.deepEqual(roundtripped.channels_detected, ["Marketplace A", "Marketplace B"]);
  assert.deepEqual(roundtripped.research_sources, [{ url: "https://example.test", reason: "Source", snippet: "Snippet" }]);
});

test("CSV flattening preserves original, generated, and human columns", () => {
  const parsed = {
    fileName: "seed.csv",
    fileType: "csv" as const,
    columns: ["name", "custom"],
    rows: [{ name: "Strong", custom: "keep me" }],
    totalRows: 1,
  };
  const csv = createPorcelainCsv(parsed, [validatePorcelainLeadResult({
    name: "Strong",
    has_marketplace_a: true,
    has_marketplace_b: true,
    channels_detected: ["Marketplace A", "Marketplace B"],
    reviewer_notes: "manual note",
    research_sources: [{ url: "https://example.test", reason: "Source" }],
  })]);

  assert.match(csv, /custom/);
  assert.match(csv, /lead_id/);
  assert.match(csv, /reviewer_notes/);
  assert.match(csv, /Marketplace A, Marketplace B/);
  assert.match(csv, /manual note/);
});

test("HTML report renders strong leads, warnings, and no secrets", () => {
  const html = renderPorcelainHtmlReport([validatePorcelainLeadResult({
    name: "Strong",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    fit_score_1_to_10: 9,
    confidence_1_to_5: 4,
    best_angle: "one_inventory_across_online_channels",
    channel_evidence: "Marketplace A and Owned store evidence",
    research_sources: [{ url: "https://example.test", reason: "Source" }],
    errors: ["warning text"],
  })], "2026-05-12T00:00:00.000Z");

  assert.match(html, /Top Strong Leads/);
  assert.match(html, /Strong/);
  assert.match(html, /warning text/);
  assert.doesNotMatch(html, /sk-|ANTHROPIC_API_KEY|GOOGLE_API_KEY|XAI_API_KEY/);
});

test("XLSX export includes review tabs and human columns", async () => {
  const parsed = await parseTabularBuffer(Buffer.from("name\nStrong\nReview\n"), "seed.csv");
  const buffer = await createPorcelainWorkbookBuffer(parsed, [
    validatePorcelainLeadResult({ name: "Strong", has_marketplace_a: true, has_marketplace_b: true, has_owned_storefront: true, fit_score_1_to_10: 9 }),
    validatePorcelainLeadResult({ name: "Review", human_review_required: true, fit_score_1_to_10: 2 }),
  ]);
  const wb = await loadWorkbook(buffer);
  const actionSheet = wb.getWorksheet("Action Queue")!;
  const allLeadsSheet = wb.getWorksheet("All Leads")!;
  const actionRows = worksheetRows(actionSheet);
  const allRows = worksheetRows(allLeadsSheet);

  assert.deepEqual(wb.worksheets.map((sheet) => sheet.name), ["Action Queue", "All Leads", "Strong Leads", "Needs Review", "Summary"]);
  assert.equal(actionRows[0].Name, "Strong");
  assert.equal("lead_id" in allRows[0], true);
  assert.equal("reviewer_notes" in allRows[0], true);
  assert.equal("channel_overlap_score_0_to_5" in allRows[0], true);
  assert.equal(Boolean(actionSheet.autoFilter), true);
  assert.equal(actionSheet.columns.some((column) => Number(column.width ?? 0) >= 30), true);
});

test("XLSX Action Queue is formatted for direct review", async () => {
  const parsed = await parseTabularBuffer(Buffer.from("name\nStrong\n"), "seed.csv");
  const buffer = await createPorcelainWorkbookBuffer(parsed, [
    validatePorcelainLeadResult({
      name: "Strong",
      website_url: "https://strong.example",
      source_type: "competitor_pain_signal",
      source_quality_1_to_5: 5,
      evidence_quality_1_to_5: 4,
      commercial_signal_evidence: "Long source-backed claim that should be visible in the workbook row.",
      research_sources: [{ url: "https://strong.example/source", reason: "Public evidence" }],
      contact_form_url: "https://strong.example/contact",
      contact_source_url: "https://strong.example/contact",
      fit_score_1_to_10: 9,
    }),
  ]);
  const wb = await loadWorkbook(buffer);
  const sheet = wb.getWorksheet("Action Queue")!;

  assert.equal(fillArgb(sheet.getCell("A1")), "FF1F4E78");
  assert.equal(fillArgb(sheet.getCell("A2")), "FFEAF3F8");
  assert.equal(Number(sheet.getColumn(4).width ?? 0) >= 52, true);
  assert.equal(Number(sheet.getColumn(5).width ?? 0) >= 70, true);
  assert.equal(Number(sheet.getRow(2).height ?? 0) >= 64, true);
});

test("default exports include a local spreadsheet workbook", () => {
  assert.deepEqual(parseFormats(""), ["jsonl", "csv", "html", "xlsx"]);
});

test("command provider parses JSON stdout and row failures are captured", async () => {
  const result = await callCommandProvider("prompt", { command: "node test-fixtures/mock-provider.cjs" });
  assert.equal(result.data.seller_type, "specialty_retailer");

  const failed = await enrichRow(
    { name: "Bad", marketplace_a_url: "https://www.marketplace_a.com/seller/bad/profile" },
    { provider: "command", model: "command", command: "node test-fixtures/failing-provider.cjs", runId: "run-test" },
    1
  );
  assert.equal(failed.human_review_required, true);
  assert.match(failed.errors?.join("\n") ?? "", /provider exploded/);
});

test("command provider timeout can be configured from env", async () => {
  const previous = process.env.PORCELAIN_PROVIDER_TIMEOUT_MS;
  process.env.PORCELAIN_PROVIDER_TIMEOUT_MS = "50";
  try {
    await assert.rejects(
      callCommandProvider("prompt", { command: "node test-fixtures/slow-provider.cjs" }),
      /timed out/i
    );
  } finally {
    if (previous === undefined) {
      delete process.env.PORCELAIN_PROVIDER_TIMEOUT_MS;
    } else {
      process.env.PORCELAIN_PROVIDER_TIMEOUT_MS = previous;
    }
  }
});

test("Google Sheets merge updates generated columns and preserves human columns", () => {
  const existing = [{
    lead_id: "same",
    name: "Old Name",
    fit_score_1_to_10: "4",
    reviewer_notes: "keep this",
    human_verified: "true",
  }];
  const rows = mergeSheetRows(existing, [validatePorcelainLeadResult({
    lead_id: "same",
    name: "New Name",
    has_marketplace_a: true,
    fit_score_1_to_10: 9,
    reviewer_notes: "generated should not win",
  })]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "New Name");
  assert.equal(rows[0].fit_score_1_to_10, 9);
  assert.equal(rows[0].reviewer_notes, "keep this");
  assert.equal(rows[0].human_verified, "true");
});

test("Google Sheets push upserts by lead_id and manual do-not-contact suppresses lead", async () => {
  const client = new MockSheetsClient();
  for (const tab of GOOGLE_SHEETS_TABS) await client.ensureSheet(tab, ALL_LEAD_COLUMNS);
  client.tabs.set("All Leads", [{
    lead_id: "manual",
    do_not_contact_manual: "true",
    reviewer_notes: "preserve",
  }]);

  await pushLeadsToSheets(client, [validatePorcelainLeadResult({
    lead_id: "manual",
    name: "Manual DNC",
    has_marketplace_a: true,
    fit_score_1_to_10: 9,
  })]);

  const [row] = await client.getRows("All Leads");
  assert.equal(row.reviewer_notes, "preserve");
  assert.equal(row.do_not_contact_manual, "true");
  assert.match(row.do_not_contact_reason, /Manual do-not-contact/);
  assert.equal((await client.getRows("Do Not Contact")).length, 1);
});

test("Sheets init creates expected tabs and headers", async () => {
  const client = new MockSheetsClient();
  await initialiseSheets(client);

  for (const tab of GOOGLE_SHEETS_TABS) {
    assert.equal(client.headers.has(tab), true, tab);
  }
  assert.deepEqual(client.headers.get("All Leads"), ALL_LEAD_COLUMNS);
  assert.deepEqual(client.headers.get("Outcomes"), ["lead_id", ...HUMAN_REVIEW_COLUMNS]);
  assert.deepEqual(client.headers.get("Run Log"), ["porcelain_run_id", "last_researched_at", "total_rows", "errors"]);
});

test("Action Queue sheet uses readable labels, sizing, colors, and hidden lead id", () => {
  assert.deepEqual(sheetHeaderLabels("Action Queue", ACTION_QUEUE_COLUMNS), [
    "Name",
    "Why this lead",
    "Evidence",
    "Public route",
    "Reviewer notes",
    "Operator notes",
    "Lead status",
    "Lead ID",
  ]);

  const requests = buildSheetFormatRequests("Action Queue", 123, ACTION_QUEUE_COLUMNS);
  assert.ok(requests.some((request) => request.updateSheetProperties?.properties?.gridProperties?.frozenRowCount === 1));
  assert.ok(requests.some((request) => request.repeatCell?.cell?.userEnteredFormat?.backgroundColor));
  assert.ok(requests.some((request) => request.setBasicFilter));
  assert.ok(requests.some((request) => request.updateDimensionProperties?.properties?.pixelSize === 420));
  assert.ok(requests.some((request) => request.updateDimensionProperties?.properties?.hiddenByUser === true));
});

test("Sheets pull-reviews exports only human columns keyed by lead_id", async () => {
  const client = new MockSheetsClient();
  await client.ensureSheet("All Leads", ALL_LEAD_COLUMNS);
  client.tabs.set("All Leads", [{
    lead_id: "abc",
    name: "Generated",
    reviewer_notes: "review note",
    review_status: "approved",
  }]);

  const [review] = await pullHumanReviewsFromSheets(client);
  assert.deepEqual(Object.keys(review), ["lead_id", ...HUMAN_REVIEW_COLUMNS]);
  assert.equal(review.lead_id, "abc");
  assert.equal(review.reviewer_notes, "review note");
  assert.equal("name" in review, false);
});

test("mock end-to-end run writes JSONL, CSV, HTML and can push to mock Sheets", async () => {
  const dir = await tempDir();
  const input = path.join(dir, "seed.csv");
  await fsp.writeFile(input, [
    "name,marketplace_a_url,marketplace_b_url,owned_store_url,notes",
    "Strong,https://www.marketplace_a.com/seller/strong/profile,https://www.marketplace_b.co.uk/str/strong,https://shop.strong.example,Large retailer",
  ].join("\n"));

  const result = await runPipeline({
    input,
    outputDir: dir,
    formats: ["jsonl", "csv", "html"],
    provider: "command",
    model: "command",
    command: "node test-fixtures/mock-provider.cjs",
    runId: "integration-run",
  });

  assert.equal(fs.existsSync(path.join(dir, "prospects.enriched.jsonl")), true);
  assert.equal(fs.existsSync(path.join(dir, "prospects.enriched.csv")), true);
  assert.equal(fs.existsSync(path.join(dir, "prospects.report.html")), true);
  assert.equal(result.leads[0].lead_id?.length, 64);

  const client = new MockSheetsClient();
  for (const tab of GOOGLE_SHEETS_TABS) await client.ensureSheet(tab, ALL_LEAD_COLUMNS);
  await pushLeadsToSheets(client, result.leads);
  assert.equal((await client.getRows("All Leads")).length, 1);
  assert.equal((await client.getRows("Strong Leads")).length, 1);
});

test("package exposes the CLI entrypoint without a web app dependency surface", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const dependency of ["next", "react", "react-dom", "tailwindcss", "@tailwindcss/postcss", "@vercel/analytics", "postcss", "@types/react", "eslint-config-next"]) {
    assert.equal(dependency in deps, false, dependency);
  }
  assert.equal(pkg.scripts.porcelain, "tsx src/cli/index.ts");
});

test("no code path sends outreach or sequences", () => {
  const roots = ["src", "lib", "scripts"];
  const banned = /sendgrid|smartlead|nodemailer|smtp|mailchimp|apollo|sequence/i;
  const offenders: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      if (entry.isFile() && /\.(ts|tsx|js|cjs)$/.test(entry.name) && !full.endsWith(path.join("porcelain", "emailVerification.ts"))) {
        const text = fs.readFileSync(full, "utf8");
        if (banned.test(text)) offenders.push(full);
      }
    }
  }

  roots.filter((root) => fs.existsSync(root)).forEach(walk);
  assert.deepEqual(offenders, []);
});
