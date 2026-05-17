import { buildCapabilities } from "./capabilities.ts";

export type GuideTopic = "overview" | "goal" | "seed-leads" | "env" | string | undefined;

const SEED_LEADS_PROMPT = "Use Porcelain to source 30 actionable leads.";
const ENRICH_EXISTING_PROMPT = "Use Porcelain to enrich existing review rows and rerank the Action Queue.";

function renderOverview(): string {
  const capabilities = buildCapabilities();
  return [
    "Porcelain self-steering guide",
    "",
    "Start here:",
    "  npm run porcelain -- guide goal",
    "  npm run porcelain -- doctor --goal seed-leads",
    "  npm run porcelain -- capabilities --json",
    "",
    "Available goals:",
    ...capabilities.goals.map((goal) => `  - ${goal.name}: ${goal.command}`),
    "",
    "Guardrails:",
    ...capabilities.guardrails.map((rule) => `  - ${rule}`),
  ].join("\n");
}

function renderGoalGuide(): string {
  return [
    "Porcelain goal workflow",
    "",
    "Porcelain is optimized for source-run operation: check readiness, run the goal command, inspect goal-summary.json, and either stop or follow the recommended next command.",
    "",
    "Doctor checks repository readiness by default; add --sheets only when you are using the optional Google Sheets sink.",
    "",
    "Before a Porcelain goal, run the matching doctor command:",
    "  npm run porcelain -- doctor --goal seed-leads",
    "  npm run porcelain -- doctor --goal enrich-existing",
    "",
    "Recommended goal prompts:",
    `  ${SEED_LEADS_PROMPT}`,
    `  ${ENRICH_EXISTING_PROMPT}`,
    "",
    "Direct commands:",
    "  npm run porcelain -- goal seed-leads",
    "  npm run porcelain -- goal enrich-existing",
    "",
    "Inspect progress with:",
    "  cat exports/<run_id>/goal-summary.json",
    "  npm run porcelain -- recommend-strategy --from exports/<run_id>/goal-summary.json",
  ].join("\n");
}

function renderSeedLeadsGuide(): string {
  return [
    "Seed Leads",
    "",
    "User prompt:",
    SEED_LEADS_PROMPT,
    "",
    "Default direct command:",
    "  npm run porcelain -- goal seed-leads",
    "  Defaults: 30 leads, balanced strategy, local XLSX spreadsheet plus JSONL/CSV/HTML review outputs.",
    "",
    "Required readiness:",
    "  npm run porcelain -- doctor --goal seed-leads",
    "  Doctor checks repo readiness, not provider configuration or spreadsheet credentials.",
    "",
    "Outputs:",
    "  exports/<run_id>/goal-summary.json",
    "  exports/<run_id>/goal-summary.md",
    "  exports/<run_id>/prospects.enriched.jsonl",
    "  exports/<run_id>/prospects.enriched.xlsx",
    "  exports/<run_id>/action-queue.csv",
    "  exports/<run_id>/source-metrics.csv",
    "",
    "Stopping condition:",
    "  goal-summary.json has stopping_condition_met=true and missing_reviewable_count=0.",
    "",
    "Safety:",
    "  Do not send outreach. Preserve human columns. JSONL remains canonical.",
  ].join("\n");
}

function renderEnrichExistingGuide(): string {
  return [
    "Enrich Existing",
    "",
    "User prompt:",
    ENRICH_EXISTING_PROMPT,
    "",
    "Default direct command:",
    "  npm run porcelain -- goal enrich-existing",
    "  Defaults: all existing All Leads rows, Google Sheets sink, configured sheet, Action Queue rerank.",
    "",
    "Useful variants:",
    "  npm run porcelain -- goal enrich-existing --mode missing-commercial",
    "  npm run porcelain -- goal enrich-existing --limit 10",
    "  npm run porcelain -- goal enrich-existing --sink none",
    "",
    "Required readiness:",
    "  npm run porcelain -- doctor --goal enrich-existing",
    "  Doctor checks repo and Sheets readiness, not provider configuration.",
    "",
    "Outputs:",
    "  exports/<run_id>/goal-summary.json",
    "  exports/<run_id>/goal-summary.md",
    "  exports/<run_id>/prospects.enriched.jsonl",
    "  exports/<run_id>/action-queue.csv",
    "  exports/<run_id>/source-metrics.csv",
    "",
    "Safety:",
    "  Preserve human columns. Rebuild generated ranking and Action Queue only. JSONL remains canonical.",
  ].join("\n");
}

function renderEnvGuide(): string {
  return [
    "Porcelain environment guide",
    "",
    "Goal workflow:",
    "  No provider command is required for doctor readiness.",
    "",
    "Google Sheets:",
    "  GOOGLE_SHEET_ID",
    "  GOOGLE_SHEETS_CREDENTIALS_PATH (defaults to ./secrets/google-service-account.json)",
    "",
    "Porcelain never prints command contents or service account contents.",
  ].join("\n");
}

export function renderGuide(topic: GuideTopic = "overview"): string {
  if (topic === "goal") return renderGoalGuide();
  if (topic === "seed-leads") return renderSeedLeadsGuide();
  if (topic === "enrich-existing") return renderEnrichExistingGuide();
  if (topic === "env") return renderEnvGuide();
  return renderOverview();
}
