# Goal: analyze-outcomes

Summarize review and outcome status by lead status and source type.

Command:

```bash
npm run porcelain -- goal analyze-outcomes --since 7d --source exports/<run_id>/prospects.enriched.jsonl --output-dir exports
```

The output is a local summary only. It does not update outreach, send messages, or change canonical lead data.
