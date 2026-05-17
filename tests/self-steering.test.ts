import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { execaCommand } from "execa";

import { renderGuide } from "../src/guidance/guide.ts";
import { buildCapabilities } from "../src/guidance/capabilities.ts";
import { runDoctor } from "../src/guidance/doctor.ts";
import { recommendStrategyFromSummary } from "../src/guidance/recommendStrategy.ts";
import { seedLeadsGoal } from "../src/goals/seedLeads.ts";

async function tempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), "porcelain-self-steering-test-"));
}

test("guide seed-leads prints a copy-pasteable goal prompt and safety rules", () => {
  const text = renderGuide("seed-leads");

  assert.match(text, /Use Porcelain to source 30 actionable leads/);
  assert.match(text, /npm run porcelain -- goal seed-leads/);
  assert.doesNotMatch(text, /--sink google-sheets/);
  assert.match(text, /local XLSX spreadsheet/i);
  assert.match(text, /goal-summary\.json/);
  assert.match(text, /Do not send outreach/);
});

test("capabilities describes commands, goals, guardrails, env, outputs, and verification", () => {
  const capabilities = buildCapabilities();

  assert.equal(capabilities.name, "porcelain");
  assert.equal(capabilities.goals.some((goal) => goal.name === "seed-leads"), true);
  assert.equal(capabilities.goals.some((goal) => goal.name === "enrich-existing"), true);
  assert.equal(capabilities.goals.find((goal) => goal.name === "seed-leads")?.command, "npm run porcelain -- goal seed-leads");
  assert.equal(capabilities.goals.find((goal) => goal.name === "seed-leads")?.outputs.includes("prospects.enriched.xlsx"), true);
  assert.equal(capabilities.goals.find((goal) => goal.name === "enrich-existing")?.command, "npm run porcelain -- goal enrich-existing");
  assert.equal(capabilities.commands.some((command) => command.command.includes("guide goal")), true);
  assert.equal(capabilities.commands.some((command) => command.command.includes("guide seed-leads")), true);
  assert.equal(capabilities.required_env.some((env) => env.name === "PORCELAIN_LLM_COMMAND"), false);
  assert.equal(capabilities.required_env.some((env) => env.name === "OPENAI_API_KEY"), false);
  assert.equal(capabilities.required_env.some((env) => env.name === "ANTHROPIC_API_KEY"), false);
  assert.equal(capabilities.required_env.some((env) => env.name === "GEMINI_API_KEY"), false);
  assert.equal(capabilities.required_env.some((env) => env.name === "GROK_API_KEY"), false);
  assert.equal(capabilities.required_env.some((env) => env.name === "GOOGLE_SHEET_ID"), true);
  assert.equal(capabilities.guardrails.includes("Never send outreach from Porcelain."), true);
  assert.equal(capabilities.verification_commands.includes("npm test"), true);
});

test("goal guide and environment example do not advertise a provider wrapper", () => {
  const envExample = fs.readFileSync(".env.example", "utf8");
  const guide = renderGuide("goal");

  assert.match(guide, /Doctor checks repository readiness/i);
  assert.doesNotMatch(guide, /Google Sheets readiness only/);
  assert.doesNotMatch(guide, /provider wrapper/i);
  assert.doesNotMatch(envExample, /provider-wrapper/i);
  assert.doesNotMatch(envExample, /PORCELAIN_PROVIDER_MODEL/);
});

test("doctor reports actionable readiness failures without requiring a research provider or spreadsheet credentials", async () => {
  const dir = await tempDir();
  const credentials = path.join(dir, "google-service-account.json");
  await fsp.writeFile(credentials, "{}", "utf8");

  const result = await runDoctor({
    goal: "seed-leads",
    cwd: process.cwd(),
    env: {},
  });

  assert.equal(result.ok, true);
  assert.equal(result.fixes.some((fix) => fix.includes("PORCELAIN_LLM_COMMAND")), false);
  assert.equal(result.fixes.some((fix) => fix.includes("GOOGLE_SHEET_ID")), false);

  const missingSheets = await runDoctor({
    goal: "seed-leads",
    sheets: true,
    cwd: process.cwd(),
    env: {
      OPENAI_API_KEY: "ignored-openai-key",
    },
  });

  assert.equal(missingSheets.ok, false);
  assert.match(missingSheets.fixes.join("\n"), /GOOGLE_SHEET_ID/);
  assert.doesNotMatch(missingSheets.fixes.join("\n"), /PORCELAIN_LLM_COMMAND/);

  const enrichExistingReady = await runDoctor({
    goal: "enrich-existing",
    cwd: process.cwd(),
    env: {
      GOOGLE_SHEET_ID: "secret-sheet-id",
      GOOGLE_SHEETS_CREDENTIALS_PATH: credentials,
    },
  });

  assert.equal(enrichExistingReady.ok, true);
});

test("strategy recommendation chooses next action from goal summary", () => {
  assert.deepEqual(recommendStrategyFromSummary({
    requested_reviewable_count: 10,
    p1_count: 6,
    p2_count: 5,
    p3_count: 2,
    top_source_streams: [{ source_type: "search_discovery", source_query: "x", p1_count: 3, p2_count: 2 }],
    errors: [],
  }).recommended_command, "porcelain goal prepare-review-briefs --count 10 --source <latest enriched JSONL> --output-dir review-briefs");

  assert.match(recommendStrategyFromSummary({
    requested_reviewable_count: 10,
    p1_count: 0,
    p2_count: 1,
    p3_count: 0,
    top_source_streams: [{ source_type: "pain_signal", source_query: "competitor pricing", p1_count: 0, p2_count: 1 }],
    errors: [],
  }).recommended_command, /--strategy competitor-price-watch/);
});

test("seed-leads summary exposes explicit stopping and next-command fields", async () => {
  const dir = await tempDir();
  const result = await seedLeadsGoal({
    count: 2,
    strategy: "balanced",
    outputDir: dir,
    provider: "command",
    model: "command",
    command: "node test-fixtures/mock-goal-provider.cjs",
  });

  assert.equal(result.summary.goal_status, "success");
  assert.equal(result.summary.stopping_condition_met, true);
  assert.equal(result.summary.missing_reviewable_count, 0);
  assert.equal(result.summary.safe_to_push_to_sheets, true);
  assert.equal(result.summary.human_action_required, false);
  assert.equal(result.summary.top_10_leads[0]?.priority_bucket, "P1");
  assert.equal((result.summary.top_10_leads[0]?.priority_score_1_to_100 ?? 0) > 0, true);
  assert.equal(result.summary.top_10_leads[0]?.recommended_next_action, "verify_evidence");
  assert.match(result.summary.recommended_next_command, /porcelain goal prepare-review-briefs/);
  assert.equal(fs.existsSync(result.outputs.enrichedXlsx), true);
});

test("CLI exposes self-steering commands", async () => {
  const guide = await execaCommand("npm run --silent porcelain -- guide seed-leads", { shell: true });
  assert.match(guide.stdout, /Use Porcelain to source 30 actionable leads/);

  const capabilities = await execaCommand("npm run --silent porcelain -- capabilities --json", { shell: true });
  assert.equal(JSON.parse(capabilities.stdout).name, "porcelain");

  const doctor = await execaCommand("npm run --silent porcelain -- doctor --goal seed-leads", {
    shell: true,
    env: {
      ...process.env,
      PORCELAIN_LLM_COMMAND: "node test-fixtures/mock-provider.cjs",
      GOOGLE_SHEET_ID: process.env.GOOGLE_SHEET_ID ?? "test-sheet-id",
      GOOGLE_SHEETS_CREDENTIALS_PATH: process.env.GOOGLE_SHEETS_CREDENTIALS_PATH ?? "./secrets/google-service-account.json",
    },
  });
  assert.match(doctor.stdout, /ready/i);
});

test("CLI seed-leads defaults to 30 leads and local XLSX output", async () => {
  const help = await execaCommand("npm run --silent porcelain -- goal seed-leads --help", { shell: true });

  assert.match(help.stdout, /--count <count>[\s\S]*default: "30"/);
  assert.match(help.stdout, /--sink <sink>[\s\S]*default:[\s\S]*"xlsx"/);
  assert.match(help.stdout, /google-sheets/);
  assert.doesNotMatch(help.stdout, /openai|anthropic|gemini|grok|--model/i);
});

test("CLI exposes review briefs without non-research workflow commands", async () => {
  const help = await execaCommand("npm run --silent porcelain -- goal --help", { shell: true });

  assert.match(help.stdout, /prepare-review-briefs/);
  assert.doesNotMatch(help.stdout, /bulk send|auto-send|campaign dashboard/i);
});
