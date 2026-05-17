# Demo Script

## Setup

```bash
npm install
npm run demo
npm run demo:briefs
npm run smoke:demo
```

## What To Show

1. The 20-row synthetic retail price and stock-monitoring seed CSV in `examples/synthetic/seed-prospects.csv`.
2. The mock provider contract in `examples/synthetic/mock-provider.cjs`.
3. The generated JSONL, formatted XLSX, CSV, and HTML outputs in `examples/output/demo/`.
4. The Action Queue fields: prospect name, ranking reason, evidence, public route, reviewer notes, status.
5. The generated review briefs under `examples/output/demo/review-briefs/`.
6. The public audit command:

```bash
npm run audit:public
```

7. The smoke gate:

```bash
npm run smoke:demo
```

8. The inspect command:

```bash
npm run porcelain -- inspect --input examples/output/demo/prospects.enriched.jsonl --json
```

9. The responsible-use guardrails in `docs/responsible-use.md`.
10. The verification command:

```bash
npm run verify
```

## Talk Track

Porcelain turns ambiguous research criteria into an auditable review queue. The important engineering choices are local execution, command-provider isolation, strict validation, JSONL provenance, a local spreadsheet review path, and human review rather than automation.
