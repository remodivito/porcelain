import path from "node:path";

import type { ModelId, Provider } from "../../lib/types.ts";
import { selectCliRows } from "../../lib/porcelain/cli.ts";
import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { DEFAULT_EXPORT_FORMATS, type ExportFormat } from "../config/schema.ts";
import { discoverSeeds, type DiscoverOptions } from "../discovery/discover.ts";
import type { SeedRecord } from "../discovery/types.ts";
import { parseSeedInput } from "../sources/input.ts";
import { enrichRows } from "./enrich.ts";
import { gatherRows } from "./gather.ts";
import { validatePorcelainLeads } from "./validate.ts";
import { writeCsvFile } from "../sinks/csv.ts";
import { writeHtmlReportFile } from "../sinks/htmlReport.ts";
import { writeJsonlFile } from "../sinks/jsonl.ts";
import { writeXlsxFile } from "../sinks/xlsx.ts";
import { writeActionQueueCsv } from "../sinks/actionQueue.ts";
import { writeSourceMetricsCsv } from "../sinks/sourceMetrics.ts";

export interface PipelineOptions {
  input: string;
  output?: string;
  outputDir: string;
  formats: ExportFormat[];
  provider: Provider;
  model: ModelId;
  command?: string;
  rows?: number;
  dryRun?: boolean;
  runId: string;
  sink?: "google-sheets";
  discover?: boolean;
  queryPack?: string;
  query?: string;
  limit?: number;
  target?: number;
  limitPerQuery?: number;
  country?: string;
  sourceType?: string;
}

export interface PipelineResult {
  leads: PorcelainLead[];
  outputs: Record<string, string>;
}

export interface DiscoverPipelineOptions extends DiscoverOptions {
  output: string;
}

export interface DiscoverPipelineResult {
  seeds: SeedRecord[];
  outputs: Record<string, string>;
}

export function parseFormats(value?: string): ExportFormat[] {
  if (!value?.trim()) return [...DEFAULT_EXPORT_FORMATS];
  return value.split(",").map((format) => format.trim().toLowerCase()).filter(Boolean) as ExportFormat[];
}

export async function gatherPipeline(options: Pick<PipelineOptions, "input" | "output" | "rows" | "dryRun">): Promise<PipelineResult> {
  const parsed = await parseSeedInput(options.input);
  const rows = selectCliRows(parsed.rows, options.rows);
  const gathered = validatePorcelainLeads(await gatherRows(rows, { dryRun: options.dryRun }) as Record<string, unknown>[]);
  const output = options.output ?? "exports/gathered.jsonl";
  await writeJsonlFile(output, gathered);
  return { leads: gathered, outputs: { jsonl: output } };
}

export async function enrichPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const parsed = await parseSeedInput(options.input);
  const rows = selectCliRows(parsed.rows, options.rows);
  const leads = await enrichRows(rows, options);
  const output = options.output ?? path.join(options.outputDir, "prospects.enriched.jsonl");
  await writeJsonlFile(output, leads);
  return { leads, outputs: { jsonl: output } };
}

export async function discoverPipeline(options: DiscoverPipelineOptions): Promise<DiscoverPipelineResult> {
  const seeds = await discoverSeeds(options);
  await writeJsonlFile(options.output, seeds);
  return { seeds, outputs: { jsonl: options.output } };
}

export async function runPipeline(options: PipelineOptions): Promise<PipelineResult> {
  let inputPath = options.input;
  const outputs: Record<string, string> = {};

  if (options.discover) {
    const discovered = await discoverPipeline({
      queryPack: options.queryPack,
      query: options.query,
      limit: options.limit,
      target: options.target,
      limitPerQuery: options.limitPerQuery,
      country: options.country,
      sourceType: options.sourceType,
      output: path.join(options.outputDir, "discovered-seeds.jsonl"),
      provider: options.provider,
      model: options.model,
      command: options.command,
      dryRun: options.dryRun,
      seedBatchId: options.runId,
    });
    inputPath = discovered.outputs.jsonl;
    outputs.discoveredSeeds = discovered.outputs.jsonl;
  }

  const parsed = await parseSeedInput(inputPath);
  const rows = selectCliRows(parsed.rows, options.rows);
  const leads = await enrichRows(rows, options);

  for (const format of options.formats) {
    if (format === "jsonl") {
      outputs.jsonl = path.join(options.outputDir, "prospects.enriched.jsonl");
      await writeJsonlFile(outputs.jsonl, leads);
    } else if (format === "csv") {
      outputs.csv = path.join(options.outputDir, "prospects.enriched.csv");
      await writeCsvFile(outputs.csv, parsed, leads);
    } else if (format === "html") {
      outputs.html = path.join(options.outputDir, "prospects.report.html");
      await writeHtmlReportFile(outputs.html, leads);
    } else if (format === "xlsx") {
      outputs.xlsx = path.join(options.outputDir, "prospects.enriched.xlsx");
      await writeXlsxFile(outputs.xlsx, parsed, leads);
    } else {
      throw new Error(`Unsupported export format: ${format}`);
    }
  }

  outputs.actionQueue = path.join(options.outputDir, "action-queue.csv");
  await writeActionQueueCsv(outputs.actionQueue, leads);
  outputs.sourceMetrics = path.join(options.outputDir, "source-metrics.csv");
  await writeSourceMetricsCsv(outputs.sourceMetrics, leads);

  return { leads, outputs };
}
