---
name: calibrate-repo
description: Fetch a public GitHub repository's pull-request history, calibrate the Reality Twin delivery model to it and judge the backtest honestly. Use when adding a demo repo, refreshing a snapshot, or when asked whether the twin can be trusted for a repo.
metadata:
  project: reality-twin
---

# Calibrating a repo

Follows `.kiro/steering/github-data.md` and rule 6 of `.kiro/steering/simulation-contract.md` (never tune on the holdout).

## Prerequisites
- `GITHUB_TOKEN` in `.env` (public read only). Never print it, never commit it.

## Steps
1. **Pick** (only when choosing new demo repos):
   `npm run pick-repos -w ingest` — ranks public repos by agent-PR count. Prefer repos with ≥ 50 agent PRs and steady weekly activity over 9 months.
2. **Fetch:**
   `npm run fetch -w ingest -- <owner>/<name>` → `data/repos/<owner>__<name>.json`. Re-running uses the cache.
3. **Calibrate and backtest:**
   `npm run calibrate -w ingest -- <owner>/<name>` → `data/repos/<owner>__<name>.calibration.json`.
4. **Read the verdict, out loud, in plain words:**
   - holdout error vs the naive baseline for merges/week and open WIP;
   - which constants were pooled (fewer than 20 agent PRs in this repo);
   - `beats-baseline` or `does-not`.
5. **Sanity-run a scenario** through the MCP server (`simulate` with `AGSHR=0.4`) or `npm run model:check -w engine -- engine/models/delivery.dyn AGSHR=0.4`, and state the direction of the change in one causal sentence.

## Rules
- If the verdict is `does-not`, keep the repo only if the UI shows that honestly; never adjust weights, windows or constants after seeing holdout error.
- Never hand-edit files in `data/repos/`; regenerate them.
- Record each calibrated repo in `docs/kiro/log.md` with its verdict.
