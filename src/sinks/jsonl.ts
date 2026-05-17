import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { validatePorcelainLeadResult } from "../../lib/porcelain/validation.ts";

export const DEFAULT_JSONL_OUTPUT = "exports/prospects.enriched.jsonl";

export async function writeJsonlFile(outputPath: string, rows: unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const body = rows.map((row) => JSON.stringify(row)).join("\n");
  await fs.writeFile(outputPath, body ? `${body}\n` : "", "utf8");
}

export async function readJsonlFile(inputPath: string): Promise<PorcelainLead[]> {
  const text = await fs.readFile(inputPath, "utf8");
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => validatePorcelainLeadResult(JSON.parse(line) as Record<string, unknown>));
}
