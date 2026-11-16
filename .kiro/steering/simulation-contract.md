---
inclusion: always
---
# Simulation contract

These rules hold for every change. A change that breaks one is wrong even if tests pass.

1. **The engine owns every number.** UI, API and AI only display or explain values the engine produced. Every displayed number traces to a run ID and a variable name.
2. **Determinism.** A run is fully described by: model file hash, parameter set, scenario edits, time settings (DT, LENGTH), seed, and engine semantics version. Re-running it gives identical output. Any engine change that alters a computed value or the run ID format increments the engine semantics version.
3. **Conservation.** Levels (stocks) change only through their rates. Units must balance in every equation; the unit checker rejects a model that doesn't.
4. **Physical sense.** Levels that represent counts (PRs, defects) never go negative. Rates that drain a level are limited by what the level holds.
5. **Numerical stability.** Halving DT must not change any output by more than the stated tolerance on the reference models.
6. **Honest calibration.** Parameters are fitted on a training window and scored on a later holdout window. The holdout error is always reported next to any forecast. Never tune on the holdout.
7. **Reference runs are sacred.** Files in `engine/fixtures/` are the ground truth for regression tests. To change one, a human edits it and explains why in the commit.
8. **AI boundary.** The LLM may output: (a) structured scenario edits validated against the model's parameter list, (b) prose that cites run IDs and variable values. It may not output numbers that are not in the run data.
