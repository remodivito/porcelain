import Papa from "papaparse";
import ExcelJS from "exceljs";

import type { OutputColumn, ParsedFile } from "../types";
import { PORCELAIN_EXPORT_COLUMNS, type PorcelainLead } from "./types.ts";
import { serializePorcelainLeadForSheet, validatePorcelainLeadResult } from "./validation.ts";

type CellValue = string | number | boolean | null;
type WorkbookColumn = { key: string; label?: string; width?: number };

const ACTION_QUEUE_WORKBOOK_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "priority_bucket", label: "Priority" },
  { key: "priority_score_1_to_100", label: "Score" },
  { key: "why_this_lead", label: "Why this lead" },
  { key: "evidence", label: "Evidence" },
  { key: "contact_route", label: "Public route" },
  { key: "reviewer_notes", label: "Reviewer notes" },
  { key: "operator_notes", label: "Operator notes" },
  { key: "lead_status", label: "Lead status" },
  { key: "lead_id", label: "Lead ID" },
] satisfies WorkbookColumn[];

const COLUMN_WIDTHS: Record<string, number> = {
  name: 30,
  website_url: 34,
  country: 18,
  city: 18,
  notes: 42,
  source: 18,
  source_type: 24,
  source_query: 28,
  source_url: 34,
  source_reason: 42,
  source_quality_1_to_5: 16,
  priority_bucket: 14,
  priority_score_1_to_100: 16,
  why_ranked_here: 56,
  why_this_lead: 56,
  recommended_next_action: 22,
  evidence: 72,
  contact_route: 40,
  channel_evidence: 64,
  commercial_signal_evidence: 64,
  research_sources: 72,
  pain_signals: 28,
  likely_inventory_scale: 26,
  reviewer_notes: 30,
  operator_notes: 30,
  lead_status: 18,
  lead_id: 18,
};

const BUCKET_ORDER = new Map([["P1", 1], ["P2", 2], ["P3", 3], ["P4", 4], ["P5", 5]]);
const HEADER_FILL = "FF1F4E78";
const HEADER_FONT = "FFFFFFFF";
const FIRST_COLUMN_FILL = "FFEAF3F8";
const BORDER_COLOR = "FFD9E2EC";

function toCellValue(value: unknown): CellValue {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === "object") return JSON.stringify(item);
        return String(item ?? "");
      })
      .join("\n");
  }
  return JSON.stringify(value);
}

function columnKeys(columns: Array<OutputColumn | string>): string[] {
  return columns.map((column) => (typeof column === "string" ? column : column.key));
}

function bucketRank(value: unknown): number {
  return BUCKET_ORDER.get(String(value ?? "")) ?? 99;
}

function compactText(value: unknown, maxLength = 220): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3).replace(/\s+\S*$/, "").trimEnd()}...`;
}

function contactRoute(lead: PorcelainLead): string {
  if (lead.public_email) return `email: ${lead.public_email}`;
  if (lead.contact_form_url) return `contact form: ${lead.contact_form_url}`;
  return "";
}

function workbookActionEvidence(lead: PorcelainLead): string {
  const lines = [
    lead.website_url ? `Website: ${lead.website_url}` : "",
    lead.commercial_signal_evidence ? `Claim: ${compactText(lead.commercial_signal_evidence)}` : "",
    lead.research_sources?.[0]?.url ? `Source: ${lead.research_sources[0].url} - ${compactText(lead.research_sources[0].reason)}` : "",
    lead.contact_source_url ? `Contact source: ${lead.contact_source_url}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

function workbookActionQueueRows(leads: PorcelainLead[]): Record<string, CellValue>[] {
  return [...leads]
    .filter((lead) => ["P1", "P2", "P3"].includes(String(lead.priority_bucket ?? "")))
    .sort((a, b) =>
      Number(b.priority_score_1_to_100 ?? 0) - Number(a.priority_score_1_to_100 ?? 0) ||
      bucketRank(a.priority_bucket) - bucketRank(b.priority_bucket) ||
      Number(b.evidence_quality_1_to_5 ?? 0) - Number(a.evidence_quality_1_to_5 ?? 0)
    )
    .map((lead) => ({
      name: lead.name ?? "",
      priority_bucket: lead.priority_bucket ?? "",
      priority_score_1_to_100: lead.priority_score_1_to_100 ?? "",
      why_this_lead: compactText(lead.why_ranked_here),
      evidence: workbookActionEvidence(lead),
      contact_route: contactRoute(lead),
      reviewer_notes: lead.reviewer_notes ?? "",
      operator_notes: lead.operator_notes ?? "",
      lead_status: lead.lead_status ?? "",
      lead_id: lead.lead_id ?? "",
    }));
}

function stringRows(rows: Record<string, unknown>[], columns: string[]): Record<string, string>[] {
  return rows.map((row) => {
    const next: Record<string, string> = {};
    for (const column of columns) {
      next[column] = String(row[column] ?? "");
    }
    return next;
  });
}

function excelCellValue(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("text" in value && value.text !== undefined) return String(value.text ?? "");
    if ("result" in value && value.result !== undefined) return String(value.result ?? "");
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((item) => item.text).join("");
    if ("hyperlink" in value && value.hyperlink !== undefined) return String(value.hyperlink ?? "");
    return JSON.stringify(value);
  }
  return String(value);
}

const ALWAYS_CSV_COLUMNS = new Set([
  "lead_id",
  "source_type",
  "source_quality_1_to_5",
  "name",
  "website_url",
  "country_inferred",
  "evidence_quality_1_to_5",
  "commercial_readiness_score_1_to_5",
  "willingness_to_pay_signal_1_to_5",
  "urgency_signal_1_to_5",
  "manual_workload_signal_1_to_5",
  "ability_to_pay_signal_1_to_5",
  "inventory_complexity_score_1_to_5",
  "commercial_signal_evidence",
  "priority_score_1_to_100",
  "priority_bucket",
  "why_ranked_here",
  "recommended_next_action",
  "channel_evidence",
  "contact_form_url",
  "contact_source_url",
  "contact_type",
  "contact_confidence_1_to_5",
  "likely_inventory_scale",
  "pain_signals",
  "fit_score_1_to_10",
  "confidence_1_to_5",
  "why_they_might_care",
  "best_angle",
  "human_review_required",
  "do_not_contact_reason",
  "research_sources",
  "last_researched_at",
  "porcelain_run_id",
  "errors",
  "review_status",
  "human_verified",
  "lead_status",
  "reviewer_notes",
  "operator_notes",
  "next_action",
  "assigned_reviewer",
  "bad_fit_reason",
  "do_not_contact_manual",
  "action_queue_status",
  "evidence_checked",
  "ready_for_review",
]);

function hasMeaningfulCsvValue(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return false;
  if (value === false) return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function csvExportColumns(originalFile: ParsedFile, serialized: Record<string, unknown>[]): OutputColumn[] {
  return PORCELAIN_EXPORT_COLUMNS.filter((column) => {
    if (originalFile.columns.includes(column.key)) return false;
    if (ALWAYS_CSV_COLUMNS.has(column.key)) return true;
    return serialized.some((row) => hasMeaningfulCsvValue(row[column.key]));
  });
}

function widthForColumn(column: string): number {
  return COLUMN_WIDTHS[column] ?? (/_url$/.test(column) ? 34 : /evidence|reason|notes|sources/.test(column) ? 48 : 18);
}

function asWorkbookColumns(columns: Array<string | WorkbookColumn>): WorkbookColumn[] {
  return columns.map((column) => typeof column === "string" ? { key: column } : column);
}

function borderStyle(): Partial<ExcelJS.Borders> {
  return {
    top: { style: "thin", color: { argb: BORDER_COLOR } },
    left: { style: "thin", color: { argb: BORDER_COLOR } },
    bottom: { style: "thin", color: { argb: BORDER_COLOR } },
    right: { style: "thin", color: { argb: BORDER_COLOR } },
  };
}

function priorityFill(value: unknown): ExcelJS.Fill | undefined {
  const bucket = String(value ?? "");
  const colors: Record<string, string> = {
    P1: "FFD9EAD3",
    P2: "FFFFF2CC",
    P3: "FFD9EAF7",
    P4: "FFFCE4D6",
    P5: "FFE7E6E6",
  };
  const color = colors[bucket];
  return color ? { type: "pattern", pattern: "solid", fgColor: { argb: color } } : undefined;
}

function appendWorksheet(
  workbook: ExcelJS.Workbook,
  name: string,
  rows: Record<string, unknown>[],
  columns: Array<string | WorkbookColumn>,
  options: { dataRowHeight?: number } = {}
): void {
  const workbookColumns = asWorkbookColumns(columns);
  const worksheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
    properties: { defaultRowHeight: options.dataRowHeight ?? 54 },
  });

  worksheet.columns = workbookColumns.map((column) => ({
    header: column.label ?? column.key,
    key: column.key,
    width: column.width ?? widthForColumn(column.key),
  }));
  worksheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: workbookColumns.length },
  };

  const header = worksheet.getRow(1);
  header.height = 28;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: HEADER_FONT } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    cell.alignment = { vertical: "middle", wrapText: true };
    cell.border = borderStyle();
  });

  for (const row of rows) {
    const next = worksheet.addRow(row);
    next.height = options.dataRowHeight ?? 54;
    next.eachCell((cell, columnNumber) => {
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = borderStyle();
      if (columnNumber === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FIRST_COLUMN_FILL } };
        cell.font = { bold: true, color: { argb: "FF17324D" } };
      }
    });

    const priorityIndex = workbookColumns.findIndex((column) => column.key === "priority_bucket") + 1;
    if (priorityIndex > 0) {
      const priorityCell = next.getCell(priorityIndex);
      const fill = priorityFill(priorityCell.value);
      if (fill) priorityCell.fill = fill;
      priorityCell.font = { bold: true, color: { argb: "FF17324D" } };
      priorityCell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    }
  }
}

export async function parseTabularBuffer(buffer: Buffer | Uint8Array, fileName: string): Promise<ParsedFile> {
  const ext = fileName.split(".").pop()?.toLowerCase();

  if (ext === "csv") {
    const parsed = Papa.parse<Record<string, unknown>>(Buffer.from(buffer).toString("utf8"), {
      header: true,
      skipEmptyLines: true,
    });
    const fatalError = parsed.errors.find((error) => error.code !== "UndetectableDelimiter");
    if (fatalError) {
      throw new Error(`CSV parse error: ${fatalError.message}`);
    }
    const columns = parsed.meta.fields ?? [];
    return {
      fileName,
      fileType: "csv",
      columns,
      rows: stringRows(parsed.data, columns),
      totalRows: parsed.data.length,
    };
  }

  if (ext === "xlsx" || ext === "xls") {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(buffer as Uint8Array) as never);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
      return {
        fileName,
        fileType: "xlsx",
        columns: [],
        rows: [],
        totalRows: 0,
      };
    }

    const headerRow = sheet.getRow(1);
    const columns = Array.from({ length: sheet.columnCount }, (_, index) => excelCellValue(headerRow.getCell(index + 1).value))
      .filter(Boolean);
    const rows: Record<string, unknown>[] = [];
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const next: Record<string, unknown> = {};
      let hasValue = false;
      columns.forEach((column, index) => {
        const value = excelCellValue(row.getCell(index + 1).value);
        if (value) hasValue = true;
        next[column] = value;
      });
      if (hasValue) rows.push(next);
    }
    return {
      fileName,
      fileType: "xlsx",
      columns,
      rows: stringRows(rows, columns),
      totalRows: rows.length,
    };
  }

  throw new Error("Unsupported file type. Please use .csv, .xlsx, or .xls");
}

export function mergeRowsWithEnrichment(
  originalFile: ParsedFile,
  enrichedRows: Record<string, unknown>[],
  newColumns: Array<OutputColumn | string>
) {
  const newColumnKeys = columnKeys(newColumns).filter((column) => !originalFile.columns.includes(column));
  const columns = [...originalFile.columns, ...newColumnKeys];
  const rows = originalFile.rows.map((row, index) => {
    const enriched = enrichedRows[index] ?? {};
    const next: Record<string, CellValue> = {};
    for (const column of columns) {
      next[column] = toCellValue(column in enriched ? enriched[column] : row[column]);
    }
    return next;
  });

  return { columns, rows };
}

function asLead(row: Record<string, unknown> | PorcelainLead): PorcelainLead {
  const looksSerialized = typeof row.channels_detected === "string" || typeof row.pain_signals === "string";
  if (looksSerialized || !("fit_score_1_to_10" in row)) {
    return validatePorcelainLeadResult(row as Record<string, unknown>);
  }
  return row as PorcelainLead;
}

function countWhere(leads: PorcelainLead[], predicate: (lead: PorcelainLead) => boolean): number {
  return leads.filter(predicate).length;
}

export function summarizePorcelainRows(leads: PorcelainLead[]) {
  const sum = (field: keyof Pick<PorcelainLead, "actual_cost_usd">) =>
    leads.reduce((total, lead) => total + Number(lead[field] ?? 0), 0);
  return [
    { metric: "total_rows", value: leads.length },
    { metric: "strong_leads_count", value: countWhere(leads, (lead) => (lead.fit_score_1_to_10 ?? 0) >= 8 && !lead.do_not_contact_reason) },
    { metric: "warm_leads_count", value: countWhere(leads, (lead) => (lead.fit_score_1_to_10 ?? 0) >= 6 && (lead.fit_score_1_to_10 ?? 0) <= 7) },
    { metric: "has_public_email_count", value: countWhere(leads, (lead) => Boolean(lead.public_email)) },
    { metric: "has_contact_form_count", value: countWhere(leads, (lead) => Boolean(lead.contact_form_url)) },
    { metric: "owned_storefront_count", value: countWhere(leads, (lead) => Boolean(lead.has_owned_storefront) || /owned[_ -]?store|storefront/i.test(String(lead.best_angle ?? ""))) },
    { metric: "physical_shop_count", value: countWhere(leads, (lead) => Boolean(lead.has_physical_shop)) },
    { metric: "needs_review_count", value: countWhere(leads, (lead) => Boolean(lead.human_review_required)) },
    { metric: "ignored_count", value: countWhere(leads, (lead) => Boolean(lead.do_not_contact_reason) || (lead.fit_score_1_to_10 ?? 0) <= 3) },
    { metric: "actual_total_cost_usd", value: sum("actual_cost_usd") },
  ];
}

export async function createPorcelainWorkbookBuffer(
  originalFile: ParsedFile,
  enrichedRows: Array<Record<string, unknown> | PorcelainLead>
): Promise<Buffer> {
  const leads = enrichedRows.map((row) => asLead(row));
  const serialized = leads.map((lead) => serializePorcelainLeadForSheet(lead));
  const merged = mergeRowsWithEnrichment(originalFile, serialized, PORCELAIN_EXPORT_COLUMNS);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Porcelain";
  workbook.created = new Date();
  workbook.modified = new Date();

  appendWorksheet(workbook, "Action Queue", workbookActionQueueRows(leads), ACTION_QUEUE_WORKBOOK_COLUMNS, { dataRowHeight: 72 });
  appendWorksheet(workbook, "All Leads", merged.rows, merged.columns, { dataRowHeight: 54 });

  const strongRows = merged.rows.filter((row) => Number(row.fit_score_1_to_10) >= 8 && !String(row.do_not_contact_reason ?? "").trim());
  const reviewRows = merged.rows.filter((row) => row.human_review_required === true || row.human_review_required === "true");
  appendWorksheet(workbook, "Strong Leads", strongRows, merged.columns, { dataRowHeight: 54 });
  appendWorksheet(workbook, "Needs Review", reviewRows, merged.columns, { dataRowHeight: 54 });
  appendWorksheet(workbook, "Summary", summarizePorcelainRows(leads), ["metric", "value"], { dataRowHeight: 24 });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function createPorcelainCsv(originalFile: ParsedFile, enrichedRows: Array<Record<string, unknown> | PorcelainLead>): string {
  const leads = enrichedRows.map((row) => asLead(row));
  const serialized = leads.map((lead) => serializePorcelainLeadForSheet(lead));
  const merged = mergeRowsWithEnrichment(originalFile, serialized, csvExportColumns(originalFile, serialized));
  return Papa.unparse(merged.rows, { columns: merged.columns });
}
