# Architecture

Porcelain is a source-run TypeScript CLI. It has no hosted service, account system, database, or public frontend.

## Data Flow

```text
seed rows or query pack
  -> deterministic gather
  -> command-provider enrichment
  -> validation and normalization
  -> scoring and ranking
  -> JSONL canonical output
  -> XLSX / CSV / HTML / optional Google Sheets review views
```

## Main Modules

- `src/cli/index.ts`: command definitions.
- `src/pipeline/`: gather, enrich, validate, discover, and run orchestration.
- `src/providers/command.ts`: local command-provider execution.
- `src/sinks/`: file and Google Sheets outputs.
- `src/config/schema.ts`: generated and human-review columns.
- `src/goals/`: higher-level workflows.
- `src/guidance/`: self-steering guide, doctor, capabilities, and strategy recommendation.
- `src/guidance/inspect.ts`: JSONL output summaries for demos and handoff checks.
- `src/guidance/publicAudit.ts`: local publication-risk scan for public-facing artifacts.
- `lib/porcelain/`: first profile implementation layer.
- `profiles/`: public profile documentation and demo assets.

## Storage

JSONL is canonical. XLSX, CSV, HTML, and Google Sheets are generated review views.

## Provider Boundary

Porcelain writes a prompt to stdin and expects JSON on stdout. It does not store command contents and does not require direct model API keys.

## Review Boundary

Generated columns can be refreshed. Human columns are preserved by default. Review briefs are source-verification artifacts only.
