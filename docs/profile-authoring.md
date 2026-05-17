# Profile Authoring

Profiles let Porcelain apply the same research pipeline to different ranking problems.

## Profile Contents

A profile should define:

- purpose and target records
- input seed fields
- provider prompt
- required structured output
- evidence quality rules
- ranking rules
- review queue columns
- synthetic demo data
- query packs

## Current Profile

`profiles/retail-price-monitor-demo/` is the public demo profile. It uses synthetic retail price-monitoring data and demonstrates ranking by competitor pricing evidence, stock availability signals, commercial readiness, and source quality.

The profile has both a human-readable `profile.md` and a machine-readable `profile.json` manifest.

## Adding Another Profile

1. Create `profiles/<profile-name>/profile.md`.
2. Add synthetic seed rows.
3. Add a mock provider.
4. Add a profile prompt.
5. Add focused tests for ranking and validation.
6. Add a demo command or documented command sequence.

Do not add outreach generation to a profile. Profiles should produce evidence and review artifacts only.
