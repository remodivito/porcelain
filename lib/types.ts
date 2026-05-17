export type Provider = "command";
export type ModelId = "command";

export interface OutputColumn {
  key: string;
  label: string;
}

export interface ParsedFile {
  fileName: string;
  fileType: "xlsx" | "csv";
  columns: string[];
  rows: Record<string, string>[];
  totalRows: number;
}
