import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execaCommand } from "execa";
import ExcelJS from "exceljs";

function read(filePath: string): string {
  return fs.readFileSync(filePath, "utf8");
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(fullPath) : [fullPath];
  });
}

async function loadWorkbook(filePath: string): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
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

test("package exposes source-run public demo, brief, audit, and verification commands", () => {
  const pkg = JSON.parse(read("package.json")) as { private?: boolean; license?: string; scripts?: Record<string, string>; description?: string; keywords?: string[] };

  assert.notEqual(pkg.private, true);
  assert.equal(pkg.license, "MIT");
  assert.match(pkg.description ?? "", /local-first evidence-backed AI research pipeline/i);
  assert.equal(pkg.scripts?.demo, "tsx src/cli/index.ts demo");
  assert.equal(pkg.scripts?.["demo:briefs"], "tsx src/cli/index.ts demo --briefs");
  assert.equal(pkg.scripts?.["smoke:demo"], "tsx src/cli/index.ts smoke-demo");
  assert.equal(pkg.scripts?.["audit:public"], "tsx src/cli/index.ts audit-public");
  assert.equal(pkg.scripts?.typecheck, "tsc --noEmit");
  assert.equal(pkg.scripts?.verify, "npm run typecheck && npm run lint && npm test");
  assert.equal(pkg.keywords?.includes("research-ops"), true);
});

test("README and required portfolio docs frame Porcelain generically before the retail price-monitoring demo", () => {
  const readme = read("README.md");
  const firstScreen = readme.slice(0, 1200);

  assert.match(firstScreen, /local-first AI research pipeline/i);
  assert.match(firstScreen, /ranked, evidence-backed review queue/i);
  assert.match(firstScreen, /npm run demo/);

  for (const doc of [
    "docs/product-spec.md",
    "docs/case-study.md",
    "docs/architecture.md",
    "docs/responsible-use.md",
    "docs/profile-authoring.md",
    "docs/demo-script.md",
    "LICENSE",
    "profiles/retail-price-monitor-demo/profile.md",
  ]) {
    assert.equal(fs.existsSync(doc), true, `${doc} should exist`);
  }
});

test("public demo artifacts use a retail price-monitoring GTM scenario", () => {
  const publicDemoFiles = [
    "README.md",
    ...walkFiles("docs"),
    ...walkFiles("examples").filter((file) => !file.includes(`${path.sep}output${path.sep}`)),
    ...walkFiles("profiles"),
    ...walkFiles("query-packs"),
  ];
  const combined = publicDemoFiles.map((file) => read(file)).join("\n");

  assert.match(combined, /price|pricing/i);
  assert.match(combined, /stock|availability/i);
  assert.match(combined, /competitor/i);
});

test("public demo writes reviewable outputs without credentials or provider errors", async () => {
  const outputDir = await fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-public-demo-"));

  await execaCommand(`npm run --silent porcelain -- demo --output-dir "${outputDir}"`, { shell: true });

  const seedRows = read("examples/synthetic/seed-prospects.csv").trim().split(/\r?\n/).slice(1);
  const jsonl = read(path.join(outputDir, "prospects.enriched.jsonl"));
  const csv = read(path.join(outputDir, "prospects.enriched.csv"));
  const workbookPath = path.join(outputDir, "prospects.enriched.xlsx");
  const actionQueue = read(path.join(outputDir, "action-queue.csv"));
  const html = read(path.join(outputDir, "prospects.report.html"));
  const workbook = await loadWorkbook(workbookPath);
  const actionQueueSheet = workbook.getWorksheet("Action Queue")!;
  const allLeadsSheet = workbook.getWorksheet("All Leads")!;
  const actionQueueRows = worksheetRows(actionQueueSheet);
  const allLeads = worksheetRows(allLeadsSheet);

  assert.equal(seedRows.length >= 20, true);
  assert.doesNotMatch(jsonl, /EPERM|enrichment error|Missing command provider/i);
  assert.match(`${jsonl}\n${csv}\n${actionQueue}\n${html}`, /price|pricing|stock|availability/i);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["Action Queue", "All Leads", "Strong Leads", "Needs Review", "Summary"]);
  assert.equal(allLeads.length >= 20, true);
  assert.equal(actionQueueRows.length >= 10, true);
  assert.equal(allLeads.some((row) => row.name === "Summit Supply Co."), true);
  assert.equal("reviewer_notes" in allLeads[0], true);
  assert.equal(Boolean(actionQueueSheet.autoFilter), true);
  assert.equal(actionQueueSheet.columns.some((column) => Number(column.width ?? 0) >= 70), true);
  assert.equal(fillArgb(actionQueueSheet.getCell("A1")), "FF1F4E78");
  assert.equal(fillArgb(actionQueueSheet.getCell("A2")), "FFEAF3F8");
  assert.equal(Number(actionQueueSheet.getRow(2).height ?? 0) >= 64, true);
  assert.match(jsonl, /"priority_bucket":"P1"|"priority_bucket":"P2"|"priority_bucket":"P3"/);
  assert.match(actionQueue, /why_this_lead/);
  assert.match(actionQueue, /Summit Supply Co\./);
});

test("public demo can also write review briefs", async () => {
  const outputDir = await fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-public-demo-briefs-"));
  const staleDir = path.join(outputDir, "review-briefs", "stale-demo-row");
  await fsp.mkdir(staleDir, { recursive: true });
  await fsp.writeFile(path.join(staleDir, "brief.md"), "# stale\n", "utf8");

  await execaCommand(`npm run --silent porcelain -- demo --briefs --output-dir "${outputDir}"`, { shell: true });

  const briefsDir = path.join(outputDir, "review-briefs");
  const files = walkFiles(briefsDir).map((file) => path.relative(briefsDir, file).replace(/\\/g, "/"));

  assert.equal(files.filter((file) => file.endsWith("brief.md")).length, 5);
  assert.equal(files.some((file) => file.includes("stale-demo-row")), false);
  assert.equal(files.some((file) => file.endsWith("brief.md")), true);
  assert.equal(files.some((file) => file.endsWith("evidence.md")), true);
  assert.equal(files.some((file) => file.endsWith("ranking-rationale.md")), true);
  assert.equal(files.some((file) => file.endsWith("verification-notes.md")), true);
  assert.equal(files.some((file) => /email|message|outreach/i.test(file)), false);
});

test("public demo smoke gate fails closed unless demo output is reviewable", async () => {
  const outputDir = await fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-public-demo-smoke-"));

  const smoke = await execaCommand(`npm run --silent smoke:demo -- --output-dir "${outputDir}"`, { shell: true });

  assert.match(smoke.stdout, /Demo smoke: OK/);
  assert.match(smoke.stdout, /20 rows/);
  assert.match(smoke.stdout, /reviewable rows/i);
  assert.match(read(path.join(outputDir, "action-queue.csv")), /Summit Supply Co\./);
});

test("demo smoke validation rejects provider-error output", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-public-demo-bad-smoke-"));
  const jsonl = path.join(dir, "prospects.enriched.jsonl");
  const actionQueue = path.join(dir, "action-queue.csv");
  await fsp.writeFile(jsonl, `${JSON.stringify({
    name: "Broken Demo Row",
    priority_bucket: "P5",
    priority_score_1_to_100: 0,
    evidence_quality_1_to_5: 2,
    errors: ["Command failed with EPERM: node examples/synthetic/mock-provider.cjs"],
  })}\n`, "utf8");
  await fsp.writeFile(actionQueue, "name,why_this_lead,evidence,contact_route,reviewer_notes,operator_notes,lead_status,lead_id\n", "utf8");
  const { assertDemoSmokeHealthy } = await import("../src/guidance/demoSmoke.ts");

  await assert.rejects(
    () => assertDemoSmokeHealthy({ jsonl, actionQueue }),
    /Demo smoke: FAILED[\s\S]*Missing XLSX[\s\S]*fewer than 20[\s\S]*row error[\s\S]*zero reviewable[\s\S]*Action Queue is empty/i
  );
});

test("profile manifest describes the demo as configurable and research-only", () => {
  const manifestPath = "profiles/retail-price-monitor-demo/profile.json";
  const manifest = JSON.parse(read(manifestPath)) as {
    id?: string;
    display_name?: string;
    profile_type?: string;
    guardrails?: string[];
    review_outputs?: string[];
    ranking_signals?: string[];
  };

  assert.equal(manifest.id, "retail-price-monitor-demo");
  assert.equal(manifest.profile_type, "prospect-ranking");
  assert.match(manifest.display_name ?? "", /demo/i);
  assert.equal(manifest.guardrails?.some((rule) => /no outreach/i.test(rule)), true);
  assert.equal(manifest.review_outputs?.includes("xlsx"), true);
  assert.equal(manifest.review_outputs?.includes("action_queue"), true);
  assert.equal(manifest.ranking_signals?.includes("evidence_quality"), true);
});

test("inspect command summarizes output quality as JSON", async () => {
  const inspect = await execaCommand("npm run --silent porcelain -- inspect --input examples/porcelain-output.example.jsonl --json", { shell: true });
  const summary = JSON.parse(inspect.stdout) as {
    total_rows?: number;
    priority_counts?: Record<string, number>;
    error_count?: number;
    top_prospects?: Array<{ name?: string; priority_bucket?: string }>;
  };

  assert.equal(summary.total_rows, 1);
  assert.equal(summary.priority_counts?.P1, 1);
  assert.equal(summary.error_count, 0);
  assert.equal(summary.top_prospects?.[0]?.name, "Summit Supply Co.");
});

test("public audit command verifies public source surface", async () => {
  const audit = await execaCommand("npm run --silent porcelain -- audit-public --json", { shell: true });
  const result = JSON.parse(audit.stdout) as { ok?: boolean; checked_files?: number; failures?: string[]; warnings?: string[] };

  assert.equal(result.ok, true);
  assert.equal((result.checked_files ?? 0) > 0, true);
  assert.deepEqual(result.failures, []);
  assert.equal(result.warnings?.some((warning) => /fresh public repository/i.test(warning)), true);
});
