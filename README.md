![Porcelain](docs/assets/porcelain-banner.jpg)

Porcelain is a local-first AI research pipeline for turning a fuzzy prospecting goal into a ranked, evidence-backed review queue.

It reads seed rows or query packs, gathers public evidence, asks a headless command provider for structured research, validates the result, scores fit and evidence quality, and exports canonical JSONL plus spreadsheet-ready XLSX, CSV, HTML, and optional Google Sheets review views.

It does not send outreach, write message drafts, guess emails, automate private messages, or run a hosted backend.

<img width="1243" height="532" alt="image" src="https://github.com/user-attachments/assets/8dbe9976-bd7c-4e6e-8af3-58b34f8a6b9d" />

## Quickstart

```bash
npm install
npm run demo
npm run demo:briefs
npm run smoke:demo
npm run audit:public
npm run verify
```

The demo uses 20 synthetic rows and a mock provider. It writes local outputs under `examples/output/demo/`, including a formatted `prospects.enriched.xlsx` workbook with an Action Queue tab, and requires no credentials. `demo:briefs` also writes source-backed review briefs for the top ranked prospects. `smoke:demo` fails if the demo writes provider errors, fewer than 20 rows, zero reviewable rows, or an empty Action Queue.

## What This Demonstrates

- Local/headless AI workflow orchestration.
- A strict command-provider contract instead of direct API-key coupling.
- Structured validation around model output.
- Evidence quality, fit scoring, and priority buckets.
- Canonical JSONL storage with local XLSX, flat CSV, and static HTML review views.
- Optional Google Sheets review tabs for teams that want cloud sync.
- Responsible-use guardrails around research-only workflows.

## Core Commands

```bash
npm run porcelain -- guide
npm run porcelain -- doctor --goal seed-leads
npm run porcelain -- capabilities --json
npm run porcelain -- inspect --input examples/output/demo/prospects.enriched.jsonl --json
npm run porcelain -- audit-public
npm run porcelain -- run --input examples/synthetic/seed-prospects.csv --command "node examples/synthetic/mock-provider.cjs"
npm run porcelain -- goal seed-leads --command "node examples/synthetic/mock-provider.cjs"
npm run porcelain -- goal prepare-review-briefs --count 5 --source exports/<run_id>/prospects.enriched.jsonl
```

## Architecture

Porcelain is intentionally source-run and local:

- `src/cli/` exposes the command surface.
- `src/pipeline/` coordinates discovery, gather, enrich, validate, and export flows.
- `src/providers/` supports the local `command` provider.
- `src/sinks/` writes JSONL, XLSX, CSV, HTML, and optional Google Sheets rows.
- `src/config/schema.ts` separates generated fields from human-review fields.
- `lib/porcelain/` contains the first profile implementation layer; public docs treat it as an internal module name.
- `profiles/retail-price-monitor-demo/` documents how the demo profile is configured and how a future profile should be shaped.
- `profiles/retail-price-monitor-demo/profile.json` is the machine-readable demo profile manifest.

See [docs/architecture.md](docs/architecture.md) for the system map.

## Demo Profile

The bundled demo profile ranks 20 synthetic retailers by public competitor pricing evidence, stock availability signals, and commercial-readiness signals. It is a concrete GTM example, not the whole product identity.

The long-term boundary is profile-driven:

- Profile prompt.
- Input and output schema.
- Evidence rules.
- Ranking rules.
- Review queue columns.
- Query packs and synthetic examples.

See [docs/profile-authoring.md](docs/profile-authoring.md).

## Public Audit And Inspection

`npm run audit:public` scans the public-facing source surface for missing portfolio artifacts and credential markers.

`npm run porcelain -- inspect --input <jsonl> --json` summarizes output quality: row counts, priority buckets, evidence quality, errors, top prospects, and source streams.

## Review Surfaces

JSONL is canonical because it preserves arrays, evidence, errors, and metadata. XLSX is the easiest local spreadsheet view. CSV and HTML are convenience views. Google Sheets is optional and exists only as a human review surface.

Generated columns are updated by Porcelain. Human columns such as `review_status`, `lead_status`, `reviewer_notes`, `operator_notes`, `human_verified`, and `do_not_contact_manual` are preserved unless `--overwrite-human-columns` is explicitly passed.

## Optional Google Sheets Setup

1. Create a Google Cloud project.
2. Enable the Google Sheets API.
3. Create a service account and store credentials outside version control.
4. Share the target Sheet with the service-account email.
5. Set `GOOGLE_SHEET_ID` and `GOOGLE_SHEETS_CREDENTIALS_PATH`.

```bash
npm run porcelain -- sheets init --sheet-id "$GOOGLE_SHEET_ID"
npm run sheets:push -- --input exports/prospects.enriched.jsonl --sheet-id "$GOOGLE_SHEET_ID"
npm run sheets:pull-reviews -- --sheet-id "$GOOGLE_SHEET_ID" --output data/reviews.jsonl
```

## Responsible Use

Porcelain is a prospect ranking and evidence review tool. It is not a campaign system. It does not generate outreach assets, send messages, infer personal contact details, or automate logged-in web sessions.

See [docs/responsible-use.md](docs/responsible-use.md).

## Distribution

This repository is intended as an open-source, source-run code sample. It is not published to npm. Publish from a clean public copy; do not publish private history, local exports, credentials, or real prospect data.

## License

MIT. See [LICENSE](LICENSE).

Header painting: Johannes Vermeer, [*View of Delft*](https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_View_of_Delft_-_92_-_Mauritshuis.jpg), about 1660–1661, Mauritshuis, The Hague. Public domain.
