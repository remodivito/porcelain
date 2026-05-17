# Goal: seed-leads

Run Porcelain discovery, enrichment, scoring, summaries, and optional Google Sheets push until the requested number of reviewable leads is reached or the max iteration limit is hit.

Command:

```bash
npm run porcelain -- goal seed-leads --count 30 --strategy balanced --sink google-sheets
```

Guardrails:

- Do not send outreach.
- Do not mutate Google Sheets directly outside the Sheets sink.
- Preserve human review columns.
- Treat JSONL as canonical.
