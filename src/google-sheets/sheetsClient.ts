import { google, type sheets_v4 } from "googleapis";

import { ACTION_QUEUE_COLUMNS, ALL_LEAD_COLUMNS, GOOGLE_SHEETS_TABS, HUMAN_REVIEW_COLUMNS, SOURCE_METRICS_COLUMNS } from "../config/schema.ts";

export interface SheetsClient {
  ensureSheet(tabName: string, headers: readonly string[]): Promise<void>;
  getRows(tabName: string): Promise<Record<string, string>[]>;
  setRows(tabName: string, headers: readonly string[], rows: Record<string, unknown>[]): Promise<void>;
}

function sheetRange(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'!A:ZZ`;
}

const ACTION_QUEUE_LABELS: Record<string, string> = {
  name: "Name",
  why_this_lead: "Why this lead",
  evidence: "Evidence",
  contact_route: "Public route",
  reviewer_notes: "Reviewer notes",
  operator_notes: "Operator notes",
  lead_status: "Lead status",
  lead_id: "Lead ID",
};

const ACTION_QUEUE_WIDTHS: Record<string, number> = {
  name: 220,
  why_this_lead: 420,
  evidence: 520,
  contact_route: 280,
  reviewer_notes: 260,
  operator_notes: 260,
  lead_status: 150,
  lead_id: 120,
};

function canonicalHeader(tabName: string, header: string): string {
  if (tabName !== "Action Queue") return header;
  const found = Object.entries(ACTION_QUEUE_LABELS).find(([, label]) => label === header);
  return found?.[0] ?? header;
}

export function sheetHeaderLabels(tabName: string, headers: readonly string[]): string[] {
  if (tabName !== "Action Queue") return [...headers];
  return headers.map((header) => ACTION_QUEUE_LABELS[header] ?? header);
}

export function buildSheetFormatRequests(tabName: string, sheetId: number, headers: readonly string[]): sheets_v4.Schema$Request[] {
  const columnCount = headers.length;
  const requests: sheets_v4.Schema$Request[] = [
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: { frozenRowCount: 1 },
        },
        fields: "gridProperties.frozenRowCount",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.08, green: 0.29, blue: 0.32 },
            horizontalAlignment: "CENTER",
            verticalAlignment: "MIDDLE",
            wrapStrategy: "WRAP",
            textFormat: {
              bold: true,
              foregroundColor: { red: 1, green: 1, blue: 1 },
            },
          },
        },
        fields: "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount },
        cell: {
          userEnteredFormat: {
            verticalAlignment: "TOP",
            wrapStrategy: "WRAP",
          },
        },
        fields: "userEnteredFormat(verticalAlignment,wrapStrategy)",
      },
    },
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 },
        properties: { pixelSize: 42 },
        fields: "pixelSize",
      },
    },
    {
      setBasicFilter: {
        filter: {
          range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: columnCount },
        },
      },
    },
  ];

  if (tabName === "Action Queue") {
    headers.forEach((header, index) => {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
          properties: { pixelSize: ACTION_QUEUE_WIDTHS[header] ?? 140 },
          fields: "pixelSize",
        },
      });
    });
    const leadIdIndex = headers.indexOf("lead_id");
    if (leadIdIndex >= 0) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: leadIdIndex, endIndex: leadIdIndex + 1 },
          properties: { hiddenByUser: true },
          fields: "hiddenByUser",
        },
      });
    }
  } else {
    requests.push({
      autoResizeDimensions: {
        dimensions: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: columnCount },
      },
    });
  }

  return requests;
}

export class GoogleSheetsClient implements SheetsClient {
  private readonly sheets: sheets_v4.Sheets;
  private readonly spreadsheetId: string;

  constructor(sheets: sheets_v4.Sheets, spreadsheetId: string) {
    this.sheets = sheets;
    this.spreadsheetId = spreadsheetId;
  }

  async ensureSheet(tabName: string, headers: readonly string[]): Promise<void> {
    const spreadsheet = await this.sheets.spreadsheets.get({ spreadsheetId: this.spreadsheetId });
    let sheet = spreadsheet.data.sheets?.find((candidate) => candidate.properties?.title === tabName)?.properties;
    if (!sheet) {
      const response = await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests: [{ addSheet: { properties: { title: tabName } } }] },
      });
      sheet = response.data.replies?.[0]?.addSheet?.properties;
    }
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `'${tabName.replace(/'/g, "''")}'!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [sheetHeaderLabels(tabName, headers)] },
    });
    if (sheet?.sheetId !== undefined && sheet.sheetId !== null) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests: buildSheetFormatRequests(tabName, sheet.sheetId, headers) },
      });
    }
  }

  async getRows(tabName: string): Promise<Record<string, string>[]> {
    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: sheetRange(tabName),
    });
    const values = response.data.values ?? [];
    const headers = (values[0] ?? []).map((header) => canonicalHeader(tabName, String(header)));
    return values.slice(1).map((row) => {
      const next: Record<string, string> = {};
      headers.forEach((header, index) => {
        next[header] = String(row[index] ?? "");
      });
      return next;
    });
  }

  async setRows(tabName: string, headers: readonly string[], rows: Record<string, unknown>[]): Promise<void> {
    const values = [
      sheetHeaderLabels(tabName, headers),
      ...rows.map((row) => headers.map((header) => row[header] ?? "")),
    ];
    await this.sheets.spreadsheets.values.clear({
      spreadsheetId: this.spreadsheetId,
      range: sheetRange(tabName),
    });
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `'${tabName.replace(/'/g, "''")}'!A1`,
      valueInputOption: "RAW",
      requestBody: { values },
    });
  }
}

export async function createGoogleSheetsClient(sheetId = process.env.GOOGLE_SHEET_ID): Promise<GoogleSheetsClient> {
  if (!sheetId?.trim()) throw new Error("Missing Google Sheet ID. Set GOOGLE_SHEET_ID or pass --sheet-id.");
  const keyFile = process.env.GOOGLE_SHEETS_CREDENTIALS_PATH ?? "./secrets/google-service-account.json";
  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return new GoogleSheetsClient(google.sheets({ version: "v4", auth }), sheetId);
}

export async function initialiseSheets(client: SheetsClient): Promise<void> {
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
