# Goal: prepare-review-briefs

Create local evidence review folders for the top ranked P1/P2 prospects.

## Command

```bash
npm run porcelain -- goal prepare-review-briefs --count 10 --source exports/<run_id>/prospects.enriched.jsonl --output-dir review-briefs
```

## Output

Each folder contains:

- `brief.md`
- `evidence.md`
- `ranking-rationale.md`
- `verification-notes.md`

The goal is source verification and ranking review. It does not create message drafts or campaign assets.
