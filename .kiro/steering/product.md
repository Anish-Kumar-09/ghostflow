---
inclusion: always
---
# Product: Ghostflow

Ghostflow is a digital twin of a software team's delivery pipeline. It runs on a revived DYNAMO (1959) system-dynamics engine and is calibrated from a public GitHub repository's pull-request history.

## Who it is for
An engineering manager (persona: Priya, ~10-person team) deciding whether and how to roll out AI coding agents. Secondary: tech leads and staff engineers sizing review capacity.

## The questions it answers
- If agents write X% of our PRs, what happens to lead time, review queue and rework over the next 90 days?
- Which guardrail (test gate, PR size cap, extra reviewer) removes the ghost work?
- How confident is the twin? (backtest error is always visible)

## Core experience
1. Pick one of the preloaded repos.
2. See the twin: the pipeline as stocks and flows, calibrated, with its backtest.
3. Ask a what-if in plain English. The AI turns it into equation changes; the engine runs baseline vs scenario.
4. See the difference: charts, the line-printer plot, and ghost work moving back upstream.
5. Read the explanation, which cites the run and every number it uses.

## What the twin is — and is not (from backtest v2, 2026-11-18)
- It is a **policy lab**: it compares scenarios against a calibrated baseline. Relative differences ("a test gate cuts ghost work by a third") are its strength, as in Forrester's own use of system dynamics.
- It is **not a forecaster**. In honest backtests it beat a naive baseline on merges/week for one repo (twenty) and on no repo for open WIP. The UI says this plainly on the calibration card, with v1 → v2 history, and never presents a scenario number as a prediction of the future.
- Copy uses "the twin suggests / compared with the baseline", never "will happen".
- Agent effects differ by repo (agent PRs are smaller than human PRs in twenty and supabase, larger in grafana). Showing that difference is part of the story.
- Demo repos are preloaded (twentyhq/twenty, supabase/supabase, grafana/grafana); any other public repo within the PR limit is looked up live by `api/twin`. The browser loads only weekly series and calibration files, never the per-PR records.

## Non-goals
- No accounts, no private repos, no storing user data.
- No prediction of individual developer performance. The twin models the pipeline, never people.
- The AI never invents a number. If the engine didn't compute it, it is not shown.

## Theme
Kiroween "Resurrection": DYNAMO is the dead technology brought back. Halloween elements must do real work (ghost work = rework) and stay tasteful; it is a tool a manager would actually use.
