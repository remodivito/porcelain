#!/usr/bin/env node
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";

import { readJsonlFile, writeJsonlFile } from "../sinks/jsonl.ts";
import { createGoogleSheetsClient, initialiseSheets } from "../google-sheets/sheetsClient.ts";
import { pullHumanReviewsFromSheets, pushLeadsToSheets } from "../sinks/googleSheets.ts";
import { discoverPipeline, enrichPipeline, gatherPipeline, parseFormats, runPipeline, type PipelineOptions } from "../pipeline/run.ts";
import { dedupeSeeds } from "../discovery/dedupeSeeds.ts";
import { seedLeadsGoal } from "../goals/seedLeads.ts";
import { enrichExistingGoal, type EnrichExistingMode } from "../goals/enrichExisting.ts";
import { prepareReviewBriefsGoal } from "../goals/prepareReviewBriefs.ts";
import { analyzeOutcomesGoal } from "../goals/analyzeOutcomes.ts";
import { renderGuide } from "../guidance/guide.ts";
import { renderCapabilitiesJson, buildCapabilities } from "../guidance/capabilities.ts";
import { renderDoctorResult, runDoctor } from "../guidance/doctor.ts";
import { recommendStrategyFromSummary, renderStrategyRecommendation } from "../guidance/recommendStrategy.ts";
import { inspectLeads, renderInspectSummary } from "../guidance/inspect.ts";
import { renderPublicAudit, runPublicAudit } from "../guidance/publicAudit.ts";
import { assertDemoSmokeHealthy } from "../guidance/demoSmoke.ts";

function runId(): string {
  return `porcelain-${new Date().toISOString().replace(/[:.]/g, "-")}`;
}

function commonPipelineOptions(options: Record<string, unknown>): PipelineOptions {
  return {
    input: String(options.input ?? ""),
    output: options.output ? String(options.output) : undefined,
    outputDir: String(options.outputDir ?? "exports"),
    formats: parseFormats(String(options.formats ?? "")),
    provider: "command",
    model: "command",
    command: options.command ? String(options.command) : undefined,
    rows: options.rows ? Number.parseInt(String(options.rows), 10) : undefined,
    dryRun: Boolean(options.dryRun),
    runId: runId(),
    sink: options.sink === "google-sheets" ? "google-sheets" : undefined,
    discover: Boolean(options.discover),
    queryPack: options.queryPack ? String(options.queryPack) : undefined,
    query: options.query ? String(options.query) : undefined,
    target: options.target ? Number.parseInt(String(options.target), 10) : undefined,
    limit: options.limit ? Number.parseInt(String(options.limit), 10) : undefined,
    limitPerQuery: options.limitPerQuery ? Number.parseInt(String(options.limitPerQuery), 10) : undefined,
    country: options.country ? String(options.country) : undefined,
    sourceType: options.sourceType ? String(options.sourceType) : undefined,
  };
}

function addPipelineOptions(command: Command, requireInput = true): Command {
  const configured = command
    .option("--output <path>", "single-output path for gather/enrich")
    .option("--output-dir <dir>", "directory for multi-format run outputs", "exports")
    .option("--formats <list>", "comma-separated output formats: jsonl,csv,html,xlsx")
    .option("--command <command>", "command provider shell command; receives prompt on stdin")
    .option("--rows <count>", "limit rows")
    .option("--dry-run", "skip provider calls and produce deterministic review rows");
  return requireInput
    ? configured.requiredOption("--input <path>", "CSV, XLSX, JSON, JSONL, or Apify-like JSON seed input")
    : configured.option("--input <path>", "CSV, XLSX, JSON, JSONL, or Apify-like JSON seed input");
}

function addDiscoveryOptions(command: Command): Command {
  return command
    .option("--query-pack <path>", "YAML query pack")
    .option("--query <query>", "one-off discovery query")
    .option("--target <count>", "target seed rows; alias for --limit on one-off queries")
    .option("--limit <count>", "limit for one-off query")
    .option("--limit-per-query <count>", "limit for each query-pack query")
    .option("--country <country>", "country preference")
    .option("--source-type <type>", "source type for one-off query")
    .option("--output <path>", "seed JSONL output", "data/discovered-seeds.jsonl")
    .option("--command <command>", "command provider shell command; receives prompt on stdin")
    .option("--dry-run", "write deterministic query-derived seed rows");
}

async function runPublicDemo(outputDir: string): Promise<Awaited<ReturnType<typeof runPipeline>>> {
  return runPipeline({
    input: "examples/synthetic/seed-prospects.csv",
    outputDir,
    formats: parseFormats("jsonl,csv,html,xlsx"),
    provider: "command",
    model: "command",
    command: "node examples/synthetic/mock-provider.cjs",
    runId: "porcelain-demo",
  });
}

async function readRawJsonl(inputPath: string): Promise<Record<string, unknown>[]> {
  const text = await fs.readFile(inputPath, "utf8");
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

async function main(): Promise<void> {
  const program = new Command();
  program
    .name("porcelain")
    .description("Local/headless Porcelain lead-intelligence pipeline")
    .version("1.0.0");

  addPipelineOptions(program.command("gather").description("Gather deterministic public/contact/channel evidence"))
    .action(async (options) => {
      const result = await gatherPipeline(commonPipelineOptions(options));
      console.log(`Wrote ${result.outputs.jsonl}`);
    });

  addPipelineOptions(program.command("enrich").description("Run model/agent research and write canonical JSONL"))
    .action(async (options) => {
      const result = await enrichPipeline(commonPipelineOptions(options));
      console.log(`Wrote ${result.outputs.jsonl}`);
    });

  addPipelineOptions(program.command("run").description("Run gather, enrich, validation, and selected exports"), false)
    .option("--discover", "discover seeds before enrichment")
    .option("--query-pack <path>", "YAML query pack for --discover")
    .option("--query <query>", "one-off query for --discover")
    .option("--target <count>", "target seed rows for --discover")
    .option("--limit <count>", "limit for one-off discovery query")
    .option("--limit-per-query <count>", "limit for each query-pack query")
    .option("--country <country>", "country preference for discovery")
    .option("--source-type <type>", "source type for one-off discovery query")
    .option("--sink <sink>", "optional sink: google-sheets")
    .option("--sheet-id <id>", "Google Sheet ID for --sink google-sheets")
    .action(async (options) => {
      const result = await runPipeline(commonPipelineOptions(options));
      if (options.sink === "google-sheets") {
        const client = await createGoogleSheetsClient(options.sheetId);
        await pushLeadsToSheets(client, result.leads);
      }
      for (const output of Object.values(result.outputs)) console.log(`Wrote ${output}`);
    });

  addDiscoveryOptions(program.command("discover").description("Generate noisy seed candidates from a query pack or one-off query"))
    .action(async (options) => {
      const result = await discoverPipeline({
        queryPack: options.queryPack,
        query: options.query,
        target: options.target ? Number.parseInt(String(options.target), 10) : undefined,
        limit: options.limit ? Number.parseInt(String(options.limit), 10) : undefined,
        limitPerQuery: options.limitPerQuery ? Number.parseInt(String(options.limitPerQuery), 10) : undefined,
        country: options.country,
        sourceType: options.sourceType,
        output: options.output,
        provider: "command",
        model: "command",
        command: options.command,
        dryRun: Boolean(options.dryRun),
        seedBatchId: runId(),
      });
      console.log(`Wrote ${result.outputs.jsonl}`);
    });

  program.command("guide")
    .description("Print Porcelain self-steering guidance for operators")
    .argument("[topic]", "overview, goal, seed-leads, or env")
    .action((topic) => {
      console.log(renderGuide(topic));
    });

  program.command("capabilities")
    .description("Print Porcelain capabilities for self-steering workflows")
    .option("--json", "print machine-readable JSON")
    .action((options) => {
      if (options.json) {
        console.log(renderCapabilitiesJson());
      } else {
        const capabilities = buildCapabilities();
        console.log([
          `${capabilities.name}: ${capabilities.description}`,
          "",
          "Commands:",
          ...capabilities.commands.map((command) => `- ${command.command}: ${command.purpose}`),
          "",
          "Goals:",
          ...capabilities.goals.map((goalItem) => `- ${goalItem.name}: ${goalItem.stopping_condition}`),
        ].join("\n"));
      }
    });

  program.command("doctor")
    .description("Check Porcelain readiness before a goal run")
    .option("--goal <goal>", "goal to check, such as seed-leads")
    .option("--sheets", "also check optional Google Sheets configuration")
    .action(async (options) => {
      const result = await runDoctor({
        goal: options.goal,
        sheets: Boolean(options.sheets),
      });
      console.log(renderDoctorResult(result));
      if (!result.ok) process.exitCode = result.exitCode;
    });

  program.command("recommend-strategy")
    .description("Suggest the next Porcelain command from a goal summary")
    .requiredOption("--from <path>", "goal-summary.json path")
    .action(async (options) => {
      const text = await fs.readFile(options.from, "utf8");
      const recommendation = recommendStrategyFromSummary(JSON.parse(text) as Record<string, unknown>);
      console.log(renderStrategyRecommendation(recommendation));
    });

  program.command("demo")
    .description("Run the public synthetic demo with no credentials")
    .option("--output-dir <dir>", "demo output directory", "examples/output/demo")
    .option("--briefs", "also write review briefs from the demo output")
    .action(async (options) => {
      const result = await runPublicDemo(options.outputDir);
      for (const output of Object.values(result.outputs)) console.log(`Wrote ${output}`);
      if (options.briefs) {
        await fs.rm(path.join(String(options.outputDir), "review-briefs"), { recursive: true, force: true });
        const briefs = await prepareReviewBriefsGoal({
          count: 5,
          source: result.outputs.jsonl,
          outputDir: path.join(String(options.outputDir), "review-briefs"),
        });
        console.log(`Created ${briefs.created.length} review briefs`);
      }
    });

  program.command("smoke-demo")
    .description("Run the public demo and fail if its review outputs are degraded")
    .option("--output-dir <dir>", "demo output directory", "examples/output/demo")
    .action(async (options) => {
      const result = await runPublicDemo(options.outputDir);
      for (const output of Object.values(result.outputs)) console.log(`Wrote ${output}`);
      console.log(await assertDemoSmokeHealthy(result.outputs));
    });

  program.command("inspect")
    .description("Summarize a Porcelain JSONL output")
    .requiredOption("--input <path>", "canonical JSONL input")
    .option("--json", "print machine-readable JSON")
    .action(async (options) => {
      const leads = await readJsonlFile(options.input);
      const summary = inspectLeads(leads);
      console.log(options.json ? JSON.stringify(summary, null, 2) : renderInspectSummary(summary));
    });

  program.command("audit-public")
    .description("Check the public-facing source surface for portfolio publication risks")
    .option("--json", "print machine-readable JSON")
    .action((options) => {
      const result = runPublicAudit();
      console.log(options.json ? JSON.stringify(result, null, 2) : renderPublicAudit(result));
      if (!result.ok) process.exitCode = 1;
    });

  const goal = program.command("goal").description("Run high-level Porcelain goal workflows");
  goal.command("seed-leads")
    .description("Discover, enrich, rank, summarize, and write local spreadsheet-ready review outputs")
    .option("--count <count>", "reviewable P1/P2 leads requested", "30")
    .option("--strategy <strategy>", "query pack strategy name or YAML path", "balanced")
    .option("--sink <sink>", "sink: xlsx, none, or google-sheets", "xlsx")
    .option("--output-dir <dir>", "goal output directory", "exports")
    .option("--command <command>", "command provider shell command; receives prompt on stdin")
    .option("--sheet-id <id>", "Google Sheet ID for --sink google-sheets")
    .option("--max-iterations <count>", "maximum discovery/enrichment loops")
    .option("--dry-run", "skip provider calls and produce deterministic review rows")
    .action(async (options) => {
      const selectedSink = String(options.sink ?? "xlsx");
      if (!["xlsx", "none", "google-sheets"].includes(selectedSink)) throw new Error("--sink must be xlsx, none, or google-sheets");
      const result = await seedLeadsGoal({
        count: Number.parseInt(String(options.count), 10),
        strategy: options.strategy,
        sink: selectedSink === "google-sheets" ? "google-sheets" : undefined,
        outputDir: options.outputDir,
        provider: "command",
        model: "command",
        command: options.command,
        sheetId: options.sheetId,
        maxIterations: options.maxIterations ? Number.parseInt(String(options.maxIterations), 10) : undefined,
        dryRun: Boolean(options.dryRun),
      });
      console.log(`Wrote ${result.outputs.summaryJson}`);
      console.log(`Wrote ${result.outputs.summaryMarkdown}`);
    });

  goal.command("enrich-existing")
    .description("Re-enrich existing Google Sheets leads, preserve human columns, and rerank Action Queue")
    .option("--mode <mode>", "all or missing-commercial", "all")
    .option("--limit <count>", "limit rows to enrich")
    .option("--sink <sink>", "sink: google-sheets or none", "google-sheets")
    .option("--output-dir <dir>", "goal output directory", "exports")
    .option("--command <command>", "command provider shell command; receives prompt on stdin")
    .option("--sheet-id <id>", "Google Sheet ID for --sink google-sheets")
    .option("--dry-run", "skip provider calls and produce deterministic review rows")
    .action(async (options) => {
      const mode = String(options.mode ?? "all") as EnrichExistingMode;
      if (!["all", "missing-commercial"].includes(mode)) throw new Error("--mode must be all or missing-commercial");
      const selectedSink = String(options.sink ?? "google-sheets");
      const result = await enrichExistingGoal({
        mode,
        sink: selectedSink === "none" ? "none" : "google-sheets",
        outputDir: options.outputDir,
        provider: "command",
        model: "command",
        command: options.command,
        sheetId: options.sheetId,
        limit: options.limit ? Number.parseInt(String(options.limit), 10) : undefined,
        dryRun: Boolean(options.dryRun),
      });
      console.log(`Wrote ${result.outputs.summaryJson}`);
      console.log(`Wrote ${result.outputs.summaryMarkdown}`);
    });

  goal.command("prepare-review-briefs")
    .description("Create source-backed review briefs for top Action Queue prospects")
    .requiredOption("--count <count>", "number of review briefs to create")
    .requiredOption("--source <path>", "enriched JSONL source or action-queue")
    .option("--output-dir <dir>", "review brief output directory", "review-briefs")
    .action(async (options) => {
      const source = options.source === "action-queue" ? "exports/prospects.enriched.jsonl" : options.source;
      const result = await prepareReviewBriefsGoal({
        count: Number.parseInt(String(options.count), 10),
        source,
        outputDir: options.outputDir,
      });
      console.log(`Created ${result.created.length} review briefs`);
    });

  goal.command("analyze-outcomes")
    .description("Summarize lead outcomes by status and source")
    .option("--since <duration>", "lookback duration label", "7d")
    .option("--source <path>", "enriched/review JSONL source")
    .option("--sheet-id <id>", "Google Sheet ID to read All Leads when --source is omitted")
    .option("--output-dir <dir>", "summary output directory", "exports")
    .action(async (options) => {
      const result = await analyzeOutcomesGoal({
        since: options.since,
        source: options.source,
        sheetId: options.sheetId,
        outputDir: options.outputDir,
      });
      console.log(`Wrote ${result.outputs.json}`);
      console.log(`Wrote ${result.outputs.markdown}`);
    });

  const seeds = program.command("seeds").description("Seed utilities");
  seeds.command("dedupe")
    .description("Dedupe seed JSONL rows by seed id, domain, and known channel identities")
    .requiredOption("--input <path>", "seed JSONL input")
    .requiredOption("--output <path>", "deduped seed JSONL output")
    .action(async (options) => {
      const rows = await readRawJsonl(options.input);
      const deduped = dedupeSeeds(rows);
      await writeJsonlFile(options.output, deduped);
      console.log(`Wrote ${options.output}`);
    });

  addPipelineOptions(program.command("test").description("Run a 3-row local preview/dry-run"))
    .action(async (options) => {
      const result = await runPipeline({
        ...commonPipelineOptions({ ...options, rows: options.rows ?? "3", dryRun: true }),
        formats: parseFormats(String(options.formats ?? "jsonl,csv,html")),
      });
      for (const output of Object.values(result.outputs)) console.log(`Wrote ${output}`);
    });

  const sheets = program.command("sheets").description("Google Sheets human-review surface");
  sheets.command("init")
    .description("Create/update Porcelain tabs and headers")
    .option("--sheet-id <id>", "Google Sheet ID")
    .action(async (options) => {
      const client = await createGoogleSheetsClient(options.sheetId);
      await initialiseSheets(client);
      console.log("Google Sheets tabs initialised");
    });

  sheets.command("push")
    .description("Upsert enriched JSONL rows while preserving human columns")
    .requiredOption("--input <path>", "canonical JSONL input")
    .option("--sheet-id <id>", "Google Sheet ID")
    .option("--overwrite-human-columns", "allow generated push to overwrite human columns")
    .option("--include-parked", "include P4/P5 parked rows in Action Queue")
    .action(async (options) => {
      const client = await createGoogleSheetsClient(options.sheetId);
      const leads = await readJsonlFile(options.input);
      await pushLeadsToSheets(client, leads, {
        overwriteHumanColumns: Boolean(options.overwriteHumanColumns),
        includeParked: Boolean(options.includeParked),
      });
      console.log(`Pushed ${leads.length} leads to Google Sheets`);
    });

  sheets.command("pull-reviews")
    .description("Pull human review columns into JSONL keyed by lead_id")
    .option("--sheet-id <id>", "Google Sheet ID")
    .option("--output <path>", "review JSONL output", "data/reviews.jsonl")
    .action(async (options) => {
      const client = await createGoogleSheetsClient(options.sheetId);
      const reviews = await pullHumanReviewsFromSheets(client);
      await writeJsonlFile(options.output, reviews);
      console.log(`Wrote ${options.output}`);
    });

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
