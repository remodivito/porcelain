import fs from "node:fs/promises";
import path from "node:path";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { renderPorcelainHtmlReport } from "../reports/htmlReport.ts";

export const DEFAULT_HTML_OUTPUT = "exports/prospects.report.html";

export async function writeHtmlReportFile(outputPath: string, leads: PorcelainLead[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, renderPorcelainHtmlReport(leads), "utf8");
}
