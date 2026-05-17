export function extractJSONObject(text: string): Record<string, unknown> {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("No JSON object found in response");
  }
  const parsed = JSON.parse(jsonMatch[0]);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Model response JSON must be an object");
  }
  return parsed as Record<string, unknown>;
}

export function buildFixJsonPrompt(invalidOutput: string, originalPrompt: string): string {
  return `The previous model output was invalid JSON. Please fix JSON only.

Return valid JSON only. Do not add markdown, commentary, or explanations.

Original prompt:
${originalPrompt}

Invalid output:
${invalidOutput}`;
}
