import { PORCELAIN_OUTPUT_KEYS } from "./types.ts";

export const PORCELAIN_SYSTEM_PROMPT = `You are researching one prospect for a Porcelain demo profile.

Porcelain is a local-first prospect ranking and evidence review pipeline. The bundled demo profile evaluates retailers by public competitor-pricing evidence, stock availability signals, source quality, commercial readiness, and reviewability.

Your task is to research one candidate using only public information.

Return structured JSON only.

Rules:
- Do not invent facts.
- Every positive claim must include evidence or be marked uncertain.
- Public business routes may be recorded as evidence only.
- Do not guess emails.
- Do not write message drafts.
- The main ranking signal is evidence that price, stock, or catalogue monitoring creates reviewable operational work.
- Score commercial readiness separately from source presence: willingness to pay, urgency, manual workload, ability to pay, and inventory complexity.
- Support commercial-readiness scores with public evidence. If the evidence is only channel presence, keep willingness and urgency low.
- Use disqualification_flags for low operational complexity, weak public evidence, unclear fit, or other reasons to park a row.
- Do not use do_not_contact_reason for ordinary missing evidence, weak source proof, or "needs verification"; use human_review_required=true and disqualification_flags instead.
- Use do_not_contact_reason only for true suppression: irrelevant business, explicit do-not-contact evidence, manual suppression, or legally/commercially inappropriate contact.
- Treat seed/source fields as context, not proof. Use source_url, source_query, source_reason, and public_quote to decide what needs verification.
- Return channel_archetype, evidence_quality_1_to_5, priority_reason/why_ranked_here only when supported by evidence; Porcelain will still compute authoritative priority after validation.
- If evidence is weak, lower confidence.
- If the candidate is irrelevant to price or stock monitoring, say so.`;

export function buildPorcelainPrompt(row: Record<string, unknown>): string {
  const rowJson = JSON.stringify(row, null, 2);
  const requiredFields = PORCELAIN_OUTPUT_KEYS.join("\n");

  return `${PORCELAIN_SYSTEM_PROMPT}

Input row:
${rowJson}

Required JSON fields:
${requiredFields}

Validate JSON strictly. If you are uncertain, set human_review_required=true and lower confidence_1_to_5. No evidence, no ranking.`;
}
