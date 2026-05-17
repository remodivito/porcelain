# Case Study: Evidence-First AI Research Pipeline

## Problem

Many teams need targeted prospect research but do not need a full sales automation platform. They need a repeatable way to turn ambiguous criteria into a reviewable shortlist with source-backed claims.

## Constraints

- Run locally.
- Keep JSONL as canonical storage.
- Use public evidence only.
- Allow a bring-your-own command provider.
- Preserve human review decisions.
- Avoid outreach automation entirely.

## Approach

Porcelain splits the workflow into deterministic stages: seed discovery, evidence gathering, command-provider enrichment, validation, scoring, and export. Every row can carry source evidence, row errors, and human review fields.

The local XLSX workbook is the low-friction spreadsheet review surface. The optional Google Sheets sink exists for teams that specifically want cloud sync without making Sheets the source of truth.

## Result

The public demo produces 20 ranked prospects, a formatted local XLSX workbook, source metrics, an Action Queue, and static HTML from synthetic data. It demonstrates AI workflow engineering without requiring credentials or publishing real prospect information.

## What This Shows

- Agent-operable CLI design.
- Structured LLM output validation.
- Evidence-aware ranking.
- Human-in-the-loop review.
- Local-first privacy choices.
- Practical guardrails around responsible AI usage.
