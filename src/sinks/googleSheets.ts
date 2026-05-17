import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { serializePorcelainLeadForSheet, validatePorcelainLeadResult } from "../../lib/porcelain/validation.ts";
import { ACTION_QUEUE_COLUMNS, ALL_LEAD_COLUMNS, GENERATED_COLUMNS, GOOGLE_SHEETS_TABS, HUMAN_REVIEW_COLUMNS, SOURCE_METRICS_COLUMNS } from "../config/schema.ts";
import type { SheetsClient } from "../google-sheets/sheetsClient.ts";
import { buildActionQueueRows, canonicalLeadStatusValue, humanizeQueueValue } from "./actionQueue.ts";
import { buildSourceMetricsRows } from "./sourceMetrics.ts";

export interface SheetsPushOptions {
  overwriteHumanColumns?: boolean;
  includeParked?: boolean;
}

function isTruthy(value: unknown): boolean {
  return ["true", "1", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function existingHumanValue(existing: Record<string, string> | undefined, column: string): string | undefined {
  if (!existing) return undefined;
  return existing[column];
}

function canonicalHumanValue(column: string, value: unknown): string | number | boolean | null {
  const canonical = column === "lead_status" ? canonicalLeadStatusValue(value) : value;
  if (canonical === null) return null;
  if (canonical === undefined) return "";
  if (typeof canonical === "string" || typeof canonical === "number" || typeof canonical === "boolean") return canonical;
  return String(canonical);
}

function displayActionQueueValue(column: string, value: unknown): unknown {
  if (column === "lead_status") return humanizeQueueValue(value);
  return value;
}

function serialiseLeadWithManualFlags(lead: PorcelainLead, existing?: Record<string, string>): Record<string, string | number | boolean | null> {
  const manualDnc = isTruthy(existing?.do_not_contact_manual) || Boolean(lead.do_not_contact_manual);
  return serializePorcelainLeadForSheet(validatePorcelainLeadResult({
    ...lead,
    do_not_contact_manual: manualDnc,
    do_not_contact_reason: manualDnc
      ? lead.do_not_contact_reason ?? existing?.do_not_contact_reason ?? "Manual do-not-contact flag from human review."
      : lead.do_not_contact_reason,
  }));
}

export function mergeSheetRows(
  existingRows: Record<string, string>[],
  leads: PorcelainLead[],
  options: SheetsPushOptions = {}
): Record<string, string | number | boolean | null>[] {
  const byLeadId = new Map(existingRows.filter((row) => row.lead_id).map((row) => [row.lead_id, row]));

  for (const lead of leads) {
    const existing = lead.lead_id ? byLeadId.get(lead.lead_id) : undefined;
    const generated = serialiseLeadWithManualFlags(lead, existing);
    const merged: Record<string, string | number | boolean | null> = {};

    for (const column of GENERATED_COLUMNS) {
      merged[column] = generated[column] ?? "";
    }
    for (const column of HUMAN_REVIEW_COLUMNS) {
      merged[column] = options.overwriteHumanColumns
        ? generated[column] ?? ""
        : canonicalHumanValue(column, existingHumanValue(existing, column) ?? generated[column] ?? "");
    }

    byLeadId.set(String(merged.lead_id), merged as Record<string, string>);
  }

  return Array.from(byLeadId.values());
}

function mergeActionQueueRows(
  existingRows: Record<string, string>[],
  generatedRows: Record<string, unknown>[],
  options: SheetsPushOptions = {}
): Record<string, unknown>[] {
  const existingByLeadId = new Map(existingRows.filter((row) => row.lead_id).map((row) => [row.lead_id, row]));
  return generatedRows.map((row) => {
    const existing = existingByLeadId.get(String(row.lead_id ?? ""));
    const merged: Record<string, unknown> = {};
    for (const column of ACTION_QUEUE_COLUMNS) {
      const isHuman = (HUMAN_REVIEW_COLUMNS as readonly string[]).includes(column);
      const value = isHuman && !options.overwriteHumanColumns
        ? existingHumanValue(existing, column) ?? row[column] ?? ""
        : row[column] ?? "";
      merged[column] = displayActionQueueValue(column, value);
    }
    return merged;
  });
}

function rowsForTab(tabName: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  if (tabName === "Strong Leads") {
    return rows.filter((row) => Number(row.fit_score_1_to_10 ?? 0) >= 8 && !String(row.do_not_contact_reason ?? "").trim());
  }
  if (tabName === "Needs Review") {
    return rows.filter((row) => isTruthy(row.human_review_required));
  }
  if (tabName === "Do Not Contact") {
    return rows.filter((row) => String(row.do_not_contact_reason ?? "").trim() || isTruthy(row.do_not_contact_manual));
  }
  return rows;
}

async function ensurePushTabs(client: SheetsClient): Promise<void> {
  for (const tab of GOOGLE_SHEETS_TABS) {
    if (tab === "Action Queue") {
      await client.ensureSheet(tab, ACTION_QUEUE_COLUMNS);
    } else if (tab === "Source Metrics") {
      await client.ensureSheet(tab, SOURCE_METRICS_COLUMNS);
    } else if (tab === "Outcomes") {
      await client.ensureSheet(tab, ["lead_id", ...HUMAN_REVIEW_COLUMNS]);
    } else if (tab === "Run Log") {
      await client.ensureSheet(tab, ["porcelain_run_id", "last_researched_at", "total_rows", "errors"]);
    } else {
      await client.ensureSheet(tab, ALL_LEAD_COLUMNS);
    }
  }
}

export async function pushLeadsToSheets(client: SheetsClient, leads: PorcelainLead[], options: SheetsPushOptions = {}): Promise<void> {
  await ensurePushTabs(client);

  const allExisting = await client.getRows("All Leads");
  const allRows = mergeSheetRows(allExisting, leads, options);
  await client.setRows("All Leads", ALL_LEAD_COLUMNS, allRows);

  for (const tab of ["Strong Leads", "Needs Review", "Do Not Contact"] as const) {
    const existing = await client.getRows(tab);
    const tabRows = mergeSheetRows(existing, rowsForTab(tab, allRows).map((row) => validatePorcelainLeadResult(row)), options);
    await client.setRows(tab, ALL_LEAD_COLUMNS, tabRows);
  }

  const actionExisting = await client.getRows("Action Queue");
  const actionRows = mergeActionQueueRows(actionExisting, buildActionQueueRows(allRows.map((row) => validatePorcelainLeadResult(row)), { includeParked: options.includeParked }), options);
  await client.setRows("Action Queue", ACTION_QUEUE_COLUMNS, actionRows);
  await client.setRows("Source Metrics", SOURCE_METRICS_COLUMNS, buildSourceMetricsRows(allRows.map((row) => validatePorcelainLeadResult(row))).map((row) => ({ ...row })));
}

export async function pullHumanReviewsFromSheets(client: SheetsClient): Promise<Record<string, string>[]> {
  const rows = await client.getRows("All Leads");
  const actionRows = new Map((await client.getRows("Action Queue")).filter((row) => row.lead_id).map((row) => [row.lead_id, row]));
  return rows
    .filter((row) => row.lead_id)
    .map((row) => {
      const next: Record<string, string> = { lead_id: row.lead_id };
      const actionRow = actionRows.get(row.lead_id);
      for (const column of HUMAN_REVIEW_COLUMNS) {
        next[column] = String(canonicalHumanValue(column, existingHumanValue(actionRow, column) || existingHumanValue(row, column) || ""));
      }
      return next;
    });
}
