# Seed Sources

Porcelain seed rows can come from reusable query packs, manual research, or local JSONL/CSV files. The goal is reviewable yield, not maximum raw candidate count.

## Source Types

- `search_discovery`: general search-driven candidates.
- `pain_signal`: public evidence of workflow pain.
- `competitor_pain_signal`: public comparison or migration evidence.
- `retail_price_monitor`: demo-profile retailers with competitor pricing or stock availability evidence.
- `manual_research`: hand-added candidates with a public source URL.
- `manual_seed`: local seed rows without a richer source stream.
- `apify_dataset`: imported public dataset rows.
- `unknown`: fallback for incomplete rows.

## Quality Rules

Each query pack sets `source_quality_1_to_5`. High source quality does not guarantee high priority; Porcelain still validates evidence, channel fit, commercial-readiness signals, and review risk.

## Public Demo Data

Portfolio fixtures should be synthetic, use `.example` or `.test` domains, and avoid real contact details. Use `examples/synthetic/` for runnable public demos.
