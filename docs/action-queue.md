# Action Queue

The Action Queue is the sparse review surface for ranked prospects. It is designed for quick human scanning, not for campaign management.

Default columns:

- `name`
- `why_this_lead`
- `evidence`
- `contact_route`
- `reviewer_notes`
- `operator_notes`
- `lead_status`
- `lead_id`

`lead_id` is hidden in Google Sheets formatting but remains present for stable row updates.

## Review Model

Generated values explain why a prospect is ranked and point to source evidence. Human columns are preserved unless `--overwrite-human-columns` is passed.

The queue should answer:

- What is this prospect?
- Why did Porcelain rank it?
- Which public evidence supports the ranking?
- What still needs human verification?

## Public Route Field

`contact_route` is displayed as "Public route" in Sheets. It is source evidence only. It is not a recommended action and Porcelain does not send messages.

## Status Values

Common review statuses:

- `new`
- `needs_evidence_check`
- `evidence_checked`
- `ready_for_review`
- `reviewed`
- `selected`
- `bad_fit`
- `do_not_contact`
- `parked`

## Outputs

Default local outputs:

- `exports/prospects.enriched.jsonl`
- `exports/prospects.enriched.xlsx`
- `exports/prospects.enriched.csv`
- `exports/prospects.report.html`
- `exports/action-queue.csv`
- `exports/source-metrics.csv`
