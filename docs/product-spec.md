# Porcelain Product Spec

## Product Definition

Porcelain is a local-first AI research pipeline that turns seed records or search goals into ranked, evidence-backed prospect review queues.

It is built for evaluating prospects, accounts, vendors, opportunities, or targets using public evidence, structured validation, and human review.

Porcelain does not send outreach, write message drafts, automate DMs, guess contact details, or manage campaigns.

## Core User Journey

1. Choose a profile.
2. Provide seed rows or a query pack.
3. Gather deterministic public evidence where available.
4. Send a profile-specific prompt to a user-supplied command provider.
5. Validate and normalize structured JSON output.
6. Score fit, evidence quality, and review priority.
7. Write JSONL, XLSX, CSV, HTML, and optional Google Sheets review views.
8. Review ranked prospects outside any automated messaging workflow.

## Profile Boundary

Profiles own:

- prompt text
- input fields
- output fields
- evidence rules
- ranking rules
- review queue columns
- synthetic demo data
- query packs

The public demo profile is `profiles/retail-price-monitor-demo/`.

## Public Acceptance Criteria

- `npm install && npm run demo` works without secrets and writes at least 20 synthetic rows to a formatted local XLSX workbook.
- `npm run demo:briefs` writes local review briefs.
- `npm run audit:public` passes for the public-facing source surface.
- `npm run porcelain -- inspect --input <jsonl> --json` summarizes output quality.
- `npm run verify` passes.
- README explains the project generically before the demo profile.
- Demo data is synthetic.
- No outreach-generation feature is part of the public surface.
- XLSX is the default spreadsheet review surface; Google Sheets is optional review infrastructure.
- Safety guardrails are documented.
