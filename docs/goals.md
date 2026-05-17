# Goals

Porcelain goal commands are the controlled way to run multi-step prospect ranking workflows.

## `goal seed-leads`

Discovers, enriches, validates, ranks, writes local JSONL and XLSX review outputs, and optionally pushes generated rows to Google Sheets.

```bash
npm run porcelain -- goal seed-leads --count 30 --strategy balanced --command "$PORCELAIN_LLM_COMMAND"
```

Outputs:

- `exports/<run_id>/goal-summary.json`
- `exports/<run_id>/goal-summary.md`
- `exports/<run_id>/prospects.enriched.jsonl`
- `exports/<run_id>/prospects.enriched.xlsx`
- `exports/<run_id>/action-queue.csv`
- `exports/<run_id>/source-metrics.csv`

Stop when `goal-summary.json` has `stopping_condition_met=true`.

## `goal enrich-existing`

Reads existing Google Sheets rows, re-enriches them, preserves human columns, writes local outputs, and reranks Action Queue by default.

```bash
npm run porcelain -- goal enrich-existing --mode all
npm run porcelain -- goal enrich-existing --mode missing-commercial
```

## `goal prepare-review-briefs`

Creates local review folders for the top P1/P2 prospects.

```bash
npm run porcelain -- goal prepare-review-briefs --count 10 --source exports/<run_id>/prospects.enriched.jsonl --output-dir review-briefs
```

Each folder contains:

- `brief.md`
- `evidence.md`
- `ranking-rationale.md`
- `verification-notes.md`

No message drafts are generated.

## `goal analyze-outcomes`

Summarizes review outcomes by status and source.

```bash
npm run porcelain -- goal analyze-outcomes --since 7d --source exports/<run_id>/prospects.enriched.jsonl
```
