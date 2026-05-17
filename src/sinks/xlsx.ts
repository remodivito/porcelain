import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import type { ParsedFile } from "../../lib/types.ts";
import { createPorcelainWorkbookBuffer } from "../../lib/porcelain/table.ts";

export const DEFAULT_XLSX_OUTPUT = "exports/prospects.enriched.xlsx";

export async function writeXlsxFile(outputPath: string, originalFile: ParsedFile, leads: PorcelainLead[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, await createPorcelainWorkbookBuffer(originalFile, leads));
}
