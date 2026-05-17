import fs from "node:fs/promises";
import path from "node:path";

import type { ParsedFile } from "../../lib/types.ts";
import { normalizeApifyDatasetItems } from "../../lib/porcelain/apify.ts";
import { parseTabularBuffer } from "../../lib/porcelain/table.ts";

function stringifyRow(row: Record<string, unknown>, columns: string[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const column of columns) {
    const value = row[column];
    next[column] = Array.isArray(value) || (value && typeof value === "object")
      ? JSON.stringify(value)
      : String(value ?? "");
  }
  return next;
}

function rowsToParsedFile(fileName: string, rows: Record<string, unknown>[]): ParsedFile {
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return {
    fileName,
    fileType: "csv",
    columns,
    rows: rows.map((row) => stringifyRow(row, columns)),
    totalRows: rows.length,
  };
}

function parseJsonLines(text: string): Record<string, unknown>[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function looksLikeApifyDataset(items: Record<string, unknown>[]): boolean {
  return items.some((item) =>
    "input_url" in item ||
    "pages_visited" in item ||
    "public_emails" in item ||
    "marketplace_a_urls" in item ||
    "marketplace_b_urls" in item
  );
}

export async function parseSeedInput(inputPath: string): Promise<ParsedFile> {
  const buffer = await fs.readFile(inputPath);
  const fileName = path.basename(inputPath);
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".jsonl")) {
    return rowsToParsedFile(fileName, parseJsonLines(buffer.toString("utf8")));
  }

  if (lower.endsWith(".json")) {
    const parsed = JSON.parse(buffer.toString("utf8"));
    if (!Array.isArray(parsed)) throw new Error("JSON seed input must be an array.");
    const items = parsed as Record<string, unknown>[];
    const rows = looksLikeApifyDataset(items)
      ? normalizeApifyDatasetItems(items).map((item) => ({ ...item }))
      : items;
    return rowsToParsedFile(fileName, rows);
  }

  return parseTabularBuffer(buffer, fileName);
}
