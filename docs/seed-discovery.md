# Seed Discovery

Porcelain can create noisy seed candidates before enrichment. Discovery is local and research-only: it writes seed JSONL, then enrichment and scoring decide which rows deserve human review.

For normal operation, start with:

```bash
npm run porcelain -- goal seed-leads --command "node examples/synthetic/mock-provider.cjs"
```

## Lower-Level Discovery

```bash
npm run porcelain -- discover --query-pack ./query-packs/balanced.yaml --target 30 --output data/discovered-seeds.jsonl --command "$PORCELAIN_LLM_COMMAND"
npm run porcelain -- seeds dedupe --input data/discovered-seeds.jsonl --output data/discovered-seeds.deduped.jsonl
npm run porcelain -- run --input data/discovered-seeds.deduped.jsonl --command "$PORCELAIN_LLM_COMMAND"
```

## Seed Fields

Discovery writes:

- `lead_id_seed`
- `seed_id`
- `seed_batch_id`
- `source_type`
- `source_query`
- `source_url`
- `source_reason`
- `source_quality_1_to_5`
- candidate channel URLs
- `country`
- `city`
- `public_quote`
- `notes`

Enrichment preserves those fields so every ranked prospect can be traced back to its source stream.

## Review Rhythm

One practical rhythm:

1. Run a seed goal.
2. Review the Action Queue.
3. Verify evidence for the strongest rows.
4. Prepare review briefs for a small shortlist.
5. Record outcomes or suppression reasons in human columns.

Porcelain stops at ranking and evidence review. Any business action happens outside the tool.
