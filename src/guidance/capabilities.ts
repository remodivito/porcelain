export interface PorcelainCommandCapability {
  command: string;
  purpose: string;
}

export interface PorcelainGoalCapability {
  name: string;
  command: string;
  outputs: string[];
  stopping_condition: string;
}

export interface PorcelainEnvRequirement {
  name: string;
  required_for: string;
  secret: boolean;
}

export interface PorcelainCapabilities {
  name: "porcelain";
  description: string;
  commands: PorcelainCommandCapability[];
  goals: PorcelainGoalCapability[];
  required_env: PorcelainEnvRequirement[];
  guardrails: string[];
  verification_commands: string[];
}

export function buildCapabilities(): PorcelainCapabilities {
  return {
    name: "porcelain",
    description: "Local-first AI research pipeline for ranking prospects by public evidence, fit, and reviewability.",
    commands: [
      { command: "npm run porcelain -- guide", purpose: "Print operator workflow guidance." },
      { command: "npm run porcelain -- guide goal", purpose: "Print the recommended goal operating loop." },
      { command: "npm run porcelain -- guide seed-leads", purpose: "Print the recommended seed-leads goal prompt and command." },
      { command: "npm run porcelain -- guide enrich-existing", purpose: "Print the recommended enrich-existing goal prompt and command." },
      { command: "npm run porcelain -- doctor --goal seed-leads", purpose: "Check repository readiness before running lead seeding." },
      { command: "npm run porcelain -- doctor --goal enrich-existing", purpose: "Check repository and Google Sheets readiness before refreshing existing leads." },
      { command: "npm run porcelain -- capabilities --json", purpose: "Print this machine-readable capability manifest." },
      { command: "npm run porcelain -- recommend-strategy --from exports/<run_id>/goal-summary.json", purpose: "Suggest the next Porcelain command from a goal summary." },
    ],
    goals: [
      {
        name: "seed-leads",
        command: "npm run porcelain -- goal seed-leads",
        outputs: ["goal-summary.json", "goal-summary.md", "prospects.enriched.jsonl", "prospects.enriched.xlsx", "action-queue.csv", "source-metrics.csv"],
        stopping_condition: "goal-summary.json has stopping_condition_met=true and missing_reviewable_count=0.",
      },
      {
        name: "enrich-existing",
        command: "npm run porcelain -- goal enrich-existing",
        outputs: ["goal-summary.json", "goal-summary.md", "prospects.enriched.jsonl", "prospects.enriched.xlsx", "action-queue.csv", "source-metrics.csv"],
        stopping_condition: "Existing Google Sheets leads are re-enriched and Action Queue is reranked.",
      },
      {
        name: "prepare-review-briefs",
        command: "npm run porcelain -- goal prepare-review-briefs --count 10 --source exports/<run_id>/prospects.enriched.jsonl --output-dir review-briefs",
        outputs: ["brief.md", "evidence.md", "ranking-rationale.md", "verification-notes.md"],
        stopping_condition: "Requested number of P1/P2 review-brief folders exists.",
      },
      {
        name: "analyze-outcomes",
        command: "npm run porcelain -- goal analyze-outcomes --since 7d --source exports/<run_id>/prospects.enriched.jsonl",
        outputs: ["outcomes-summary.json", "outcomes-summary.md"],
        stopping_condition: "Outcome summary files exist and contain status/source counts.",
      },
    ],
    required_env: [
      { name: "GOOGLE_SHEET_ID", required_for: "Google Sheets sink", secret: false },
      { name: "GOOGLE_SHEETS_CREDENTIALS_PATH", required_for: "Google Sheets sink", secret: true },
    ],
    guardrails: [
      "Never send outreach from Porcelain.",
      "Never automate private marketplace messages.",
      "Never guess emails or infer personal emails from names/domains.",
      "Use the goal commands as the primary operator workflow; do not require direct LLM API keys.",
      "Preserve human review columns unless --overwrite-human-columns is explicitly passed.",
      "Treat JSONL as canonical; XLSX is the easy local spreadsheet view and Google Sheets is optional.",
    ],
    verification_commands: ["npm test", "npm run lint", "npx tsc --noEmit"],
  };
}

export function renderCapabilitiesJson(): string {
  return JSON.stringify(buildCapabilities(), null, 2);
}
