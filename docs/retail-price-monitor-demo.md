# Retail Price Monitor Demo Profile

This document describes the Porcelain public demo profile. The profile ranks 20 synthetic retailers by public competitor pricing evidence, stock availability monitoring, commercial readiness, and reviewability.

The profile is intentionally concrete so the portfolio demo has substance. Porcelain itself should still be described as a generic AI research pipeline first.

## Flow

1. Read seed input from CSV, JSON, JSONL, XLSX, or a query pack.
2. Gather deterministic public evidence such as website, pricing, availability, and source context.
3. Run command-provider research.
4. Validate structured JSON output.
5. Compute source quality, evidence quality, commercial readiness, priority score, and priority bucket.
6. Write canonical JSONL, formatted local XLSX workbook, flat CSV, static HTML report, Action Queue CSV, and Source Metrics CSV.
7. Optionally upsert generated columns into Google Sheets while preserving human columns.

## Canonical Output

```bash
npm run porcelain -- run --input examples/synthetic/seed-prospects.csv --command "node examples/synthetic/mock-provider.cjs"
```

JSONL remains canonical because it preserves arrays, source evidence, row errors, and metadata.

## Review Columns

Human columns are separate from generated columns:

- `review_status`
- `human_verified`
- `lead_status`
- `reviewer_notes`
- `operator_notes`
- `next_action`
- `assigned_reviewer`
- `bad_fit_reason`
- `do_not_contact_manual`
- `action_queue_status`
- `evidence_checked`
- `ready_for_review`

## Scoring

The demo profile rewards source-backed evidence of competitor price monitoring, stock availability tracking, and public operational pain. It parks weak rows when evidence quality is low or when the ranking claim needs human verification.

## Review Briefs

Use review briefs when a human wants a local folder for the top ranked prospects:

```bash
npm run porcelain -- goal prepare-review-briefs --count 5 --source exports/<run_id>/prospects.enriched.jsonl
```

Each brief contains evidence, ranking rationale, and verification notes. It does not contain message drafts.
