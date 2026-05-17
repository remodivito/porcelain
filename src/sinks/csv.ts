import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import type { ParsedFile } from "../../lib/types.ts";
import { createPorcelainCsv } from "../../lib/porcelain/table.ts";

export const DEFAULT_CSV_OUTPUT = "exports/prospects.enriched.csv";

export async function writeCsvFile(outputPath: string, originalFile: ParsedFile, leads: PorcelainLead[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, createPorcelainCsv(originalFile, leads), "utf8");
}
