import { execaCommand } from "execa";

import type { ModelId, Provider } from "../../lib/types.ts";
import { loadQueryPack } from "./queryPacks.ts";
import { createSeedId, dedupeSeeds } from "./dedupeSeeds.ts";
import type { QueryPackQuery, SeedRecord } from "./types.ts";

export interface DiscoverOptions {
  queryPack?: string;
  query?: string;
  limit?: number;
  target?: number;
  limitPerQuery?: number;
  country?: string;
  sourceType?: string;
  provider: Provider;
  model: ModelId;
  command?: string;
  dryRun?: boolean;
  seedBatchId: string;
}

function extractJsonArray(text: string): unknown[] {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).seeds)) {
      return (parsed as Record<string, unknown>).seeds as unknown[];
    }
  } catch {
    // Try extracting an array from surrounding text below.
  }
  const match = trimmed.match(/\[[\s\S]*\]/);
  if (!match) throw new Error("No JSON seed array found in discovery response.");
  const parsed = JSON.parse(match[0]);
  if (!Array.isArray(parsed)) throw new Error("Discovery response must be a JSON array.");
  return parsed;
}

function normaliseSeed(raw: unknown, query: QueryPackQuery, seedBatchId: string): SeedRecord {
  const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const seed: SeedRecord = {
    lead_id_seed: String(item.lead_id_seed ?? item.seed_id ?? ""),
    seed_id: String(item.seed_id ?? item.lead_id_seed ?? ""),
    seed_batch_id: String(item.seed_batch_id ?? seedBatchId),
    source_type: String(item.source_type ?? query.source_type ?? "unknown"),
    source_query: String(item.source_query ?? query.query),
    source_url: String(item.source_url ?? ""),
    source_reason: String(item.source_reason ?? ""),
    source_quality_1_to_5: Number(item.source_quality_1_to_5 ?? query.source_quality_1_to_5 ?? 3),
    name: String(item.name ?? ""),
    website_url: String(item.website_url ?? ""),
    marketplace_a_url: String(item.marketplace_a_url ?? ""),
    marketplace_b_url: String(item.marketplace_b_url ?? ""),
    owned_store_url: String(item.owned_store_url ?? ""),
    country: String(item.country ?? query.country ?? ""),
    city: String(item.city ?? ""),
    public_quote: String(item.public_quote ?? ""),
    notes: String(item.notes ?? ""),
  };
  seed.seed_id = seed.seed_id || createSeedId(seed);
  seed.lead_id_seed = seed.lead_id_seed || seed.seed_id;
  return seed;
}

function discoveryPrompt(query: QueryPackQuery): string {
  return `Find candidate retailers or ecommerce operators for structured price and stock monitoring research.

Query: ${query.query}
Country preference: ${query.country ?? "any"}
Limit: ${query.limit}
Source type: ${query.source_type}
Source quality: ${query.source_quality_1_to_5}

Prioritise public evidence of competitor price monitoring, product availability checks, stock monitoring, catalogue complexity, or manual comparison workflows.
Prefer UK first unless the query says otherwise.
Return noisy candidates if plausible; enrichment will filter.
Do not invent URLs. Include source_url and source_query for every seed.
Set source_quality_1_to_5 based on source strength.

Return strict JSON array only. Each object must include lead_id_seed if known, source_type, source_query, source_url, source_reason, source_quality_1_to_5, name, website_url, country, city, public_quote, and notes.`;
}

function providerTimeoutMs(): number {
  const configured = Number.parseInt(process.env.PORCELAIN_PROVIDER_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 120000;
}

async function callDiscoveryCommand(command: string, prompt: string): Promise<unknown[]> {
  if (!command.trim()) throw new Error("Missing command provider command for discovery.");
  const result = await execaCommand(command, { input: prompt, shell: true, timeout: providerTimeoutMs() });
  return extractJsonArray(result.stdout);
}

async function discoverForQuery(query: QueryPackQuery, options: DiscoverOptions): Promise<SeedRecord[]> {
  if (options.dryRun) {
    return [normaliseSeed({
      source_type: query.source_type,
      source_query: query.query,
      source_url: `dry-run:${query.query}`,
      source_reason: "Dry-run seed generated from query.",
      source_quality_1_to_5: 1,
      name: query.query,
      country: query.country,
    }, query, options.seedBatchId)];
  }

  const prompt = discoveryPrompt(query);
  const raw = await callDiscoveryCommand(options.command ?? process.env.PORCELAIN_LLM_COMMAND ?? "", prompt);

  return raw.slice(0, query.limit).map((item) => normaliseSeed(item, query, options.seedBatchId));
}

export async function discoverSeeds(options: DiscoverOptions): Promise<SeedRecord[]> {
  let queries: QueryPackQuery[] = [];

  if (options.queryPack) {
    const pack = await loadQueryPack(options.queryPack);
    const target = options.target ?? options.limit;
    const perQueryTarget = target ? Math.max(1, Math.ceil(target / pack.queries.length)) : undefined;
    queries = pack.queries.map((query) => ({
      ...query,
      limit: options.limitPerQuery ?? perQueryTarget ?? query.limit,
      country: options.country ?? query.country,
    }));
  } else if (options.query) {
    queries = [{
      query: options.query,
      source_type: options.sourceType ?? "search_discovery",
      source_quality_1_to_5: 3,
      country: options.country,
      limit: options.target ?? options.limit ?? 25,
    }];
  } else {
    throw new Error("discover requires --query-pack or --query.");
  }

  const seeds: SeedRecord[] = [];
  for (const query of queries) {
    seeds.push(...await discoverForQuery(query, options));
  }
  const deduped = dedupeSeeds(seeds);
  return options.target ? deduped.slice(0, options.target) : deduped;
}
