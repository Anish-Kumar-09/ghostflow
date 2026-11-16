---
inclusion: fileMatch
fileMatchPattern: ["engine/**", "**/*.dyn"]
---
# DYNAMO model conventions

We revive the DYNAMO language (Pugh/Forrester, MIT, 1959; see Forrester, *Industrial Dynamics*, 1961). Keep the original syntax so the resurrection is real.

Equation types (one per line, type letter first):
- `L` level (stock): `L BACKLOG.K=BACKLOG.J+(DT)(ARRIVE.JK-START.JK)`
- `R` rate (flow): `R START.KL=MIN(BACKLOG.K/DT,CAPAC.K)`
- `A` auxiliary: `A CAPAC.K=DEVS*PRODTY`
- `C` constant: `C DEVS=10`
- `N` initial value: `N BACKLOG=40`
- `T` table and `TABLE`/`TABHL` lookups; `SMOOTH`, `DELAY3`, `CLIP`, `MIN`, `MAX`, `STEP`, `RAMP`, `PULSE` built-ins.
- Comments: lines starting with `*` (title) or `NOTE`.

Time subscripts:
- `.J` previous time, `.K` present time, `.JK` rate over the interval just ended, `.KL` rate over the interval about to start.
- Evaluation order each step: levels at K from rates JK, then auxiliaries at K (topologically sorted), then rates KL.

Units: declare in a trailing comment `(UNITS: prs/week)`. The checker propagates and rejects mismatches.

Output: `PRINT` and `PLOT` statements select variables; the classic line-printer plot is a first-class output of the engine.
