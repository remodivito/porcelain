import fs from "node:fs/promises";

import { readJsonlFile } from "../sinks/jsonl.ts";
import { inspectLeads } from "./inspect.ts";

export async function assertDemoSmokeHealthy(outputs: Record<string, string>): Promise<string> {
  const jsonl = outputs.jsonl;
  const xlsx = outputs.xlsx;
  const actionQueue = outputs.actionQueue;
  if (!jsonl) throw new Error("Demo smoke: FAILED\n- Missing JSONL output path.");
  if (!actionQueue) throw new Error("Demo smoke: FAILED\n- Missing Action Queue output path.");

  const leads = await readJsonlFile(jsonl);
  const summary = inspectLeads(leads);
  const actionQueueText = await fs.readFile(actionQueue, "utf8");
  const actionQueueRows = actionQueueText.split(/\r?\n/).filter((line) => line.trim());
  const reviewableRows = Number(summary.priority_counts.P1 ?? 0) + Number(summary.priority_counts.P2 ?? 0);
  const failures: string[] = [];

  if (!xlsx) {
    failures.push("Missing XLSX output path.");
  } else {
    try {
      const stats = await fs.stat(xlsx);
      if (stats.size === 0) failures.push("Demo XLSX is empty.");
    } catch {
      failures.push("Missing XLSX output file.");
    }
  }
  if (summary.total_rows === 0) failures.push("Demo wrote zero enriched rows.");
  if (summary.total_rows < 20) failures.push(`Demo wrote fewer than 20 enriched rows (${summary.total_rows}).`);
  if (summary.error_count > 0) failures.push(`Demo wrote ${summary.error_count} row error(s).`);
  if (reviewableRows === 0) failures.push("Demo wrote zero reviewable P1/P2 rows.");
  if (actionQueueRows.length <= 1) failures.push("Demo Action Queue is empty.");
  if (/enrichment error|Missing command provider|spawn EPERM/i.test(actionQueueText)) failures.push("Demo Action Queue contains provider failure text.");

  if (failures.length > 0) {
    throw new Error(["Demo smoke: FAILED", ...failures.map((failure) => `- ${failure}`)].join("\n"));
  }

  return `Demo smoke: OK - ${summary.total_rows} rows, ${reviewableRows} reviewable rows, ${summary.error_count} errors.`;
}
