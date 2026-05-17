import fs from "node:fs/promises";
import path from "node:path";
import Papa from "papaparse";

import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { serializePorcelainLeadForSheet, validatePorcelainLeadResult } from "../../lib/porcelain/validation.ts";
import { ACTION_QUEUE_COLUMNS } from "../config/schema.ts";

const BUCKET_ORDER = new Map([
  ["P1", 1],
  ["P2", 2],
  ["P3", 3],
  ["P4", 4],
  ["P5", 5],
]);

function bucketRank(value: unknown): number {
  return BUCKET_ORDER.get(String(value ?? "")) ?? 99;
}

function shortReason(value: unknown): string {
  const reason = String(value ?? "")
    .replace(/\s*Priority score\s+\d+\.?/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const compactKnownReasons: [RegExp, string][] = [
    [/Marketplace A,\s*Marketplace B,\s*and\s*owned storefront overlap/i, "Marketplace A + Marketplace B + owned storefront overlap."],
    [/Marketplace A and owned storefront evidence|Marketplace A plus owned storefront/i, "Marketplace A + owned storefront overlap."],
    [/Marketplace A and Marketplace B stock-sync|Marketplace A plus Marketplace B|Marketplace A and Marketplace B evidence/i, "Marketplace A + Marketplace B sync relevance."],
    [/public sync or inventory pain|competitor pain|sync or inventory pain/i, "Public sync/inventory pain."],
    [/warm-network source quality/i, "Warm source."],
    [/only Marketplace A evidence/i, "Marketplace A-only; parked for stronger evidence."],
  ];
  for (const [pattern, compact] of compactKnownReasons) {
    if (pattern.test(reason)) return compact;
  }

  const commercialMatch = reason.match(/commercial readiness[^:]*:\s*(.+)$/i);
  const commercialReason = commercialMatch ? `Commercial readiness: ${commercialMatch[1]}` : reason;
  if (commercialReason.length <= 100) return commercialReason;
  return `${commercialReason.slice(0, 97).replace(/\s+\S*$/, "").trimEnd()}...`;
}

function contactRoute(lead: PorcelainLead): string {
  if (lead.public_email) return `email: ${lead.public_email}`;
  if (lead.contact_form_url && lead.contact_type === "public_shop_phone_only") return `phone/listing: ${lead.contact_form_url}`;
  if (lead.contact_form_url) return `contact form: ${lead.contact_form_url}`;
  return "";
}

function compactText(value: unknown, maxLength = 220): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3).replace(/\s+\S*$/, "").trimEnd()}...`;
}

function addUnique(lines: string[], value: string): void {
  const line = value.trim();
  if (line && !lines.includes(line)) lines.push(line);
}

function addChannelEvidence(lines: string[], label: string, url: unknown, hasEvidence: unknown): void {
  const urlText = String(url ?? "").trim();
  if (urlText) {
    addUnique(lines, `${label}: ${urlText}`);
  } else if (hasEvidence) {
    addUnique(lines, `${label}: evidence in source`);
  }
}

function sourceEvidenceLine(source: { url?: string; reason?: string; snippet?: string | null }): string {
  const url = compactText(source.url, 160);
  if (!url) return "";
  const reason = compactText(source.reason, 160);
  const snippet = compactText(source.snippet, 160);
  if (reason && reason !== "Source listed by model") return `Source: ${url} - ${reason}`;
  if (snippet) return `Source: ${url} - ${snippet}`;
  return `Source: ${url}`;
}

function actionEvidence(lead: PorcelainLead): string {
  const lines: string[] = [];
  addChannelEvidence(lines, "Marketplace A", lead.marketplace_a_url, lead.has_marketplace_a);
  addChannelEvidence(lines, "Marketplace B", lead.marketplace_b_url, lead.has_marketplace_b);
  addChannelEvidence(lines, lead.has_owned_storefront ? "Owned store" : "Website", lead.owned_store_url || lead.website_url, lead.has_owned_storefront);

  const claim = compactText(lead.commercial_signal_evidence || lead.channel_evidence || lead.public_quote);
  if (claim) addUnique(lines, `Claim: ${claim}`);

  for (const source of lead.research_sources ?? []) {
    if (lines.length >= 7) break;
    addUnique(lines, sourceEvidenceLine(source));
  }
  if (lines.length < 7 && lead.source_url) {
    addUnique(lines, `Source: ${compactText(lead.source_url, 160)}${lead.source_reason ? ` - ${compactText(lead.source_reason, 160)}` : ""}`);
  }
  if (lines.length < 7 && lead.contact_source_url && lead.contact_source_url !== lead.source_url) {
    addUnique(lines, `Contact source: ${compactText(lead.contact_source_url, 180)}`);
  }

  return lines.join("\n");
}

function titleWord(value: string): string {
  if (value.toLowerCase() === "for") return "for";
  return `${value.charAt(0).toUpperCase()}${value.slice(1).toLowerCase()}`;
}

export function humanizeQueueValue(value: unknown): string {
  const words = String(value ?? "")
    .trim()
    .split(/_+/)
    .filter(Boolean);
  return words.map((word, index) => index === 0 ? titleWord(word) : word.toLowerCase()).join(" ");
}

export function canonicalLeadStatusValue(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export interface ActionQueueOptions {
  includeParked?: boolean;
}

export function buildActionQueueRows(leads: PorcelainLead[], options: ActionQueueOptions = {}): Record<string, string | number | boolean | null>[] {
  return leads
    .map((lead) => validatePorcelainLeadResult(lead as Record<string, unknown>))
    .filter((lead) => options.includeParked || ["P1", "P2", "P3"].includes(String(lead.priority_bucket ?? "")))
    .sort((a, b) =>
      Number(b.priority_score_1_to_100 ?? 0) - Number(a.priority_score_1_to_100 ?? 0) ||
      bucketRank(a.priority_bucket) - bucketRank(b.priority_bucket) ||
      Number(b.evidence_quality_1_to_5 ?? 0) - Number(a.evidence_quality_1_to_5 ?? 0) ||
      Number(b.source_quality_1_to_5 ?? 0) - Number(a.source_quality_1_to_5 ?? 0)
    )
    .map((lead, index) => {
      const serialized = serializePorcelainLeadForSheet({ ...lead, rank_in_action_queue: index + 1, action_queue_rank: index + 1 });
      const values: Record<string, string | number | boolean | null> = {
        ...serialized,
        priority: serialized.priority_bucket,
        why_this_lead: shortReason(serialized.why_ranked_here),
        evidence: actionEvidence(lead),
        contact_route: contactRoute(lead),
        recommended_next_action: humanizeQueueValue(serialized.recommended_next_action),
        lead_status: humanizeQueueValue(serialized.lead_status),
      };
      const row: Record<string, string | number | boolean | null> = {};
      for (const column of ACTION_QUEUE_COLUMNS) row[column] = values[column] ?? "";
      return row;
    });
}

export async function writeActionQueueCsv(outputPath: string, leads: PorcelainLead[]): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, Papa.unparse(buildActionQueueRows(leads), { columns: [...ACTION_QUEUE_COLUMNS] }), "utf8");
}
