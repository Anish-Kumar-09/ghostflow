---
inclusion: always
---
# Product: Reality Twin

Reality Twin is a digital twin of a software team's delivery pipeline. It runs on a revived DYNAMO (1959) system-dynamics engine and is calibrated from a public GitHub repository's pull-request history.

## Who it is for
An engineering manager (persona: Priya, ~10-person team) deciding whether and how to roll out AI coding agents. Secondary: tech leads and staff engineers sizing review capacity.

## The questions it answers
- If agents write X% of our PRs, what happens to lead time, review queue and rework over the next 90 days?
- Which guardrail (test gate, PR size cap, extra reviewer) removes the ghost work?
- How confident is the twin? (backtest error is always visible)

## Core experience
1. Pick a preloaded repo or paste a public repo URL.
2. See the twin: the pipeline as stocks and flows, calibrated, with its backtest.
3. Ask a what-if in plain English. The AI turns it into equation changes; the engine runs baseline vs scenario.
4. See the difference: charts, the line-printer plot, and ghost work moving back upstream.
5. Read the explanation, which cites the run and every number it uses.

## Non-goals
- No accounts, no private repos, no storing user data.
- No prediction of individual developer performance. The twin models the pipeline, never people.
- The AI never invents a number. If the engine didn't compute it, it is not shown.

## Theme
Kiroween "Resurrection": DYNAMO is the dead technology brought back. Halloween elements must do real work (ghost work = rework) and stay tasteful; it is a tool a manager would actually use.
