# Kiro evidence log

One line per session or notable event: date, Kiro surface (IDE / CLI / Crew / Web), what was done, link to the artifact. This file feeds the "How Kiro was used" write-up.

- 2026-11-16 · setup · Upgraded Kiro CLI 2.20.1 → 3.3.0 (V3 hooks, steering inclusion modes). Repo created; steering written: product, tech, structure, simulation-contract, dynamo-models (fileMatch), github-data (fileMatch).
- 2026-11-16 · Kiro CLI 3.3.0 headless (`--v3`) · scaffold ran from docs/kiro/brief-01-scaffold.md: npm workspaces (engine, ingest, mcp, web, api) with placeholder tests, tsconfig.base.json, LICENSE/.gitignore/.env.example/.gitattributes, README skeleton, four v1 hooks in .kiro/hooks (PostFileSave, PreToolUse, PostTaskExec, Stop) backed by scripts/hooks/*.mjs, and a Vitest test for guard-fixtures.
- 2026-11-16 · CLI · session sess_3cf3c9fc-4d3b-4e05-875b-94c81b0d7b66 · 48 files changed
- 2026-11-16 · IDE · session sess_43f7b0ec-f98d-46e6-a999-ba89dd5401c4 · 4 files changed
- 2026-11-17 · IDE · session sess_43f7b0ec-f98d-46e6-a999-ba89dd5401c4 · 4 files changed
- 2026-11-17 · IDE · session sess_43f7b0ec-f98d-46e6-a999-ba89dd5401c4 · 1 files changed
- 2026-11-17 · IDE · session sess_43f7b0ec-f98d-46e6-a999-ba89dd5401c4 · 12 files changed
- 2026-11-18 · IDE · session sess_43f7b0ec-f98d-46e6-a999-ba89dd5401c4 · 1 files changed
- 2026-11-18 · CLI · session sess_1ec126ca-4e24-4ce9-b770-74108f76e3da · 1 files changed
- 2026-11-18 · CLI · session sess_4df5fbe0-90b4-4be0-b72e-932cd226cb67 · 1 files changed
- 2026-11-18 | Crew headless | twin-core task 3.3: model-reviewer review of engine/models/delivery.dyn and ingest/src/model/delivery.ts. No blockers, no should-fix items. Final verdict: APPROVE. Notes applied: added a negative control to the DT-stability test. Design change recorded: `N GENG=GHOST0/REWTIM` so GHOST equals the DELAY3 content; DT=0.025 so halving DT stays within 1% of range (worst 0.56%).
- 2026-11-18 | Crew headless | twin-core task 4.4: model-reviewer review of ingest/src/calibrate/, its tests and the backtest verdict logic against simulation-contract rule 6 and the calibrate-repo skill. Round 1: no holdout leakage, CHANGES REQUIRED (one test timeout blocker, two test-strength should-fix items); all fixed. Round 2 final verdict: APPROVE. Finding worth knowing before task 7: on synthetic data, REVRATE and REVDLY are recovered exactly, but when the measured DEFH is about 1% low (always true on real data, because rework lags merges) a REWTIM of 1.6 weeks or more is fitted 20 to 30% too short. REWTIM is weakly identified by merges per week and open WIP; do not read meaning into its fitted value.