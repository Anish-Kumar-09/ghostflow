---
name: write-dyn-model
description: Write or change a DYNAMO (.dyn) simulation model for the Reality Twin engine — add a sector, a level, a rate or a scenario constant, and prove the model checks, balances units and behaves. Use whenever a task creates or edits a file under engine/models/.
metadata:
  project: reality-twin
---

# Writing a DYNAMO model

The engine is a faithful revival of DYNAMO (1959). Models must use the original card syntax. Read `.kiro/steering/dynamo-models.md` once, then follow this loop.

## 1. Plan the structure before typing equations
- List the **levels** (stocks) and, for each, its inflow and outflow **rates**. Every level changes only through its rates.
- List the **constants** a user may change in a scenario. Only `C` constants can be overridden at run time.
- Decide the time unit (weeks for Reality Twin) and a DT no larger than 1/4 of the shortest delay or smoothing time.

## 2. Write the cards
- One statement per line, keyword in column 1: `L`, `R`, `A`, `C`, `N`, `T`, `SPEC`, `PRINT`, `PLOT`, `NOTE`, `*` (title).
- Levels: `L X.K=X.J+(DT)(IN.JK-OUT.JK)` and an `N X=...` initial value.
- Rates: `R OUT.KL=...` using `.K` values. Guard every drain: `MIN(DEMAND.K,X.K/DT)` so a count never goes negative.
- Auxiliaries: `A Y.K=...`. Constants: `C NAME=number`.
- Put `(UNITS: ...)` in the comment of every equation and of `SPEC`. Use `dimensionless` for ratios.
- Built-ins available: MIN, MAX, CLIP, SWITCH, TABLE, TABHL, SMOOTH, DELAY1, DELAY3, STEP, RAMP, PULSE, NOISE.
- No blank inside an equation body — the first blank ends the body (DYNAMO's rule of the final space).

## 3. Check it — every time you save
```
npm run model:check -w engine -- engine/models/<file>.dyn
```
- Diagnostics print as `file:line:column CODE message`. Fix the first one and re-run; later ones are often consequences.
- On success it prints the run ID and, for each level, start / end / min / max.

## 4. Prove it behaves
- **Equilibrium:** with no STEP/PULSE active, every level should stay flat. If it drifts, an initial value or a rate is wrong.
- **Shock:** add a scenario override and compare, e.g.
  `npm run model:check -w engine -- engine/models/<file>.dyn AGSHR=0.4 --plot`
  The direction of every change must have a one-sentence causal explanation. If you cannot explain it, the model is wrong.
- **Counts never negative:** min of every count level must be ≥ 0.
- Halving DT in `SPEC` must not visibly change the plot.

## Never
- Never edit anything under `engine/fixtures/`; reference runs are changed by a human only.
- Never change engine code to make a model work. If the engine seems wrong, stop and report it.
- Never add a constant you cannot name a real-world meaning and unit for.
