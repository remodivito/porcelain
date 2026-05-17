import fs from "node:fs/promises";

import type { QueryPack, QueryPackQuery } from "./types.ts";

function unquote(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "");
}

function parseScalar(line: string): [string, string] | null {
  const match = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
  return match ? [match[1], unquote(match[2] ?? "")] : null;
}

function parseInlineList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return [];
  return trimmed.slice(1, -1).split(",").map((item) => unquote(item)).filter(Boolean);
}

export function parseQueryPackText(text: string): QueryPack {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const root: Record<string, string | string[]> = {};
  const queries: Array<Partial<QueryPackQuery>> = [];
  let inQueries = false;
  let current: Partial<QueryPackQuery> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+#.*$/, "");
    if (!line.trim()) continue;
    const trimmed = line.trim();

    if (trimmed === "queries:") {
      inQueries = true;
      continue;
    }

    if (!inQueries) {
      const scalar = parseScalar(trimmed);
      if (!scalar) continue;
      const [key, value] = scalar;
      root[key] = value.startsWith("[") ? parseInlineList(value) : value;
      continue;
    }

    if (trimmed.startsWith("- ")) {
      if (current?.query) queries.push(current);
      current = {};
      const item = trimmed.slice(2).trim();
      const scalar = parseScalar(item);
      if (scalar) {
        const [key, value] = scalar;
        current[key as keyof QueryPackQuery] = value as never;
      } else {
        current.query = unquote(item);
      }
      continue;
    }

    const scalar = parseScalar(trimmed);
    if (scalar && current) {
      const [key, value] = scalar;
      current[key as keyof QueryPackQuery] = key === "limit" ? Number.parseInt(value, 10) as never : value as never;
    }
  }
  if (current?.query) queries.push(current);

  const defaultSourceType = String(root.default_source_type ?? "search_discovery");
  const defaultCountry = root.default_country ? String(root.default_country) : undefined;
  const perQueryLimit = Number.parseInt(String(root.per_query_limit ?? "25"), 10);
  const defaultTarget = Number.parseInt(String(root.default_target ?? "30"), 10);
  const candidateMultiplier = Number.parseInt(String(root.candidate_multiplier ?? "6"), 10);
  const defaultSourceQuality = Number.parseInt(String(root.default_source_quality_1_to_5 ?? "3"), 10);
  const pack: QueryPack = {
    id: String(root.id ?? "query_pack"),
    description: root.description ? String(root.description) : undefined,
    target_customer: root.target_customer ? String(root.target_customer) : undefined,
    default_target: Number.isFinite(defaultTarget) ? defaultTarget : 30,
    candidate_multiplier: Number.isFinite(candidateMultiplier) ? candidateMultiplier : 6,
    default_source_type: defaultSourceType,
    default_country: defaultCountry,
    per_query_limit: Number.isFinite(perQueryLimit) ? perQueryLimit : 25,
    queries: queries
      .filter((query) => query.query)
      .map((query) => ({
        query: String(query.query),
        source_type: query.source_type ?? defaultSourceType,
        source_quality_1_to_5: Number(query.source_quality_1_to_5 ?? defaultSourceQuality) || defaultSourceQuality,
        country: query.country ?? defaultCountry,
        preferred_country: query.preferred_country ?? query.country ?? defaultCountry,
        limit: Number(query.limit ?? perQueryLimit) || 25,
        notes: query.notes,
      })),
    dedupe_by: Array.isArray(root.dedupe_by) ? root.dedupe_by : undefined,
    notes: root.notes ? String(root.notes) : undefined,
  };

  if (!pack.id.trim()) throw new Error("Query pack requires id.");
  if (pack.queries.length === 0) throw new Error("Query pack requires at least one query.");
  return pack;
}

export async function loadQueryPack(filePath: string): Promise<QueryPack> {
  return parseQueryPackText(await fs.readFile(filePath, "utf8"));
}
