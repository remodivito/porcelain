import type { ModelId, Provider } from "../../lib/types.ts";
import { buildPorcelainPrompt } from "../../lib/porcelain/prompt.ts";
import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { gatherRowEvidence } from "./gather.ts";
import { validatePorcelainLead } from "./validate.ts";
import { callProvider } from "../providers/index.ts";

export interface EnrichOptions {
  provider: Provider;
  model: ModelId;
  command?: string;
  dryRun?: boolean;
  runId: string;
}

export async function enrichRow(row: Record<string, string>, options: EnrichOptions, rowNumber = 1): Promise<PorcelainLead> {
  const gathered = await gatherRowEvidence(row, { dryRun: options.dryRun });
  const base = {
    ...row,
    ...gathered,
    porcelain_run_id: options.runId,
    model_provider: options.provider,
    model_name: options.model,
    input_tokens: 0,
    output_tokens: 0,
    web_search_count: 0,
    email_verification_count: 0,
    actual_cost_usd: 0,
    errors: [],
  };

  if (options.dryRun) {
    return validatePorcelainLead({
      ...base,
      human_review_required: true,
    });
  }

  const prompt = buildPorcelainPrompt({ ...row, deterministic_gather: gathered });
  try {
    const result = await callProvider({
      provider: options.provider,
      model: options.model,
      prompt,
      command: options.command,
    });
    return validatePorcelainLead({
      ...base,
      ...result.data,
      actual_cost_usd: 0,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      web_search_count: 0,
      errors: result.stderr ? [result.stderr] : [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown provider error";
    return validatePorcelainLead({
      ...base,
      seller_type: "irrelevant_or_unknown",
      confidence_1_to_5: 1,
      human_review_required: true,
      do_not_contact_reason: `Row ${rowNumber} enrichment error: ${message}`,
      errors: [message],
    });
  }
}

export async function enrichRows(rows: Record<string, string>[], options: EnrichOptions): Promise<PorcelainLead[]> {
  const enriched: PorcelainLead[] = [];
  for (let i = 0; i < rows.length; i++) {
    enriched.push(await enrichRow(rows[i], options, i + 1));
  }
  return enriched;
}
