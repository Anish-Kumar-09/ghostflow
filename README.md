# Ghostflow

Live app: <https://ghostflow-six-gamma.vercel.app> (60-second guided tour: <https://ghostflow-six-gamma.vercel.app/?judge=1>)

Demo video (2:28): <https://youtu.be/QGWGMULCy_4>


**If AI agents write 90% of your pull requests, does your review queue grow or shrink?** On Grafana's history, Ghostflow's model shows the review queue growing from 727 to 999 PRs by week 13, and that about 25% more review capacity (89 more reviewers) holds it. On Supabase the same rule shrinks the queue. It compares choices before you make them; it does not predict the future.

Ghostflow is an entry in the Kiroween 2026 hackathon (Resurrection category). It brings DYNAMO - the 1959 system-dynamics simulation language built at MIT by Phyllis Fox and Alexander Pugh for Jay Forrester's Industrial Dynamics group - back to life as a pure, deterministic TypeScript engine that runs in the browser and Node.

It is built for an engineering manager (and tech leads or staff engineers sizing review capacity) deciding whether and how to roll out AI coding agents. Calibrated from a public GitHub repository's pull-request history, it lets you test policy changes ("What if agents write 90% of PRs?", or "40% of PRs, plus a test gate?") against a calibrated baseline and watch lead time, review queue, and ghost work (rework PRs returning after merge) respond. It compares scenarios; it is not a forecaster.

![The start screen: 1959 cards feed a live 2026 pipeline](docs/kiro/screens/resurrection-start-1440.png)

![The workspace for a calibrated team](docs/kiro/screens/resurrection-workspace-1440.png)

## Same rule, three teams

Let AI agents write 90% of pull requests and change nothing else. After 13 weeks the model gives three different answers:

| Team | Review queue | Lead time | Ghost work (fix-ups) | What it means |
|---|---|---|---|---|
| `grafana/grafana` | 727 → 999 PRs | 2.9 → 4.4 weeks | 20 → 38 PRs | The review queue grows. About 89 more reviewers (447 instead of 358) hold it. |
| `supabase/supabase` | 166 → 99 PRs | 2.3 → 1.4 weeks | 0.8 → 2.3 PRs | Reviewers get ahead: its agent PRs are smaller and quicker to review. |
| `twentyhq/twenty` | 229 → 196 PRs | 0.9 → 0.9 weeks | 41 → 132 PRs | Reviews keep up, but fix-up work more than triples. |

Agents write at least 5 to 10% of these teams' pull requests today, so 90% is far beyond the measured data: read the direction
more than the size. The start screen shows this comparison, and every twin opens on it with **The answer**: the review
queue change and the number of reviewers that keeps it at its baseline length. Every number comes from an engine run in
the browser and carries its run ID.

## A milder rule (`grafana/grafana`, week 13)

The app also has presets closer to today. Scenario: **Agents write 40% of PRs, plus a test gate** (`AGSHR=0.4`, `TESTGATE=1`) compared with the calibrated baseline:

- Review queue (`REVQ`): **+112 PRs**
- Lead time (`LEADTM`): **+1.0 weeks**
- Ghost work (`GHOST`): **+7.8 PRs** without the test gate, **-3.8 PRs** with the test gate on

Every number in the UI carries the engine run ID and variable name that produced it.

## How it works

1. **Resurrected 1959 DYNAMO engine (`engine/`)**: Pure TypeScript (no I/O, no `Date.now()` or `Math.random()`) that parses original DYNAMO card syntax (`L`, `R`, `A`, `C`, `N`, `T`, `SPEC`, `PRINT`, `PLOT` and `.J`/`.K`/`.JK`/`.KL` time subscripts), enforces unit balance, runs Euler integration with guarded drains, produces classic 1959 line-printer plots, and hashes inputs into deterministic SHA-256 run IDs.
2. **Delivery pipeline model (`engine/models/delivery.dyn`)**: Models PRs flowing from `BACKLOG` to `REVIEW` to `MERGED`, with unmerged abandonment outflows (`ABANDB`, `ABANDR`) and a 3rd-order rework delay (`DELAY3`) feeding `GHOST` work back into `BACKLOG`. Four `C` constants are exposed as scenario levers: `AGSHR` (agent PR share), `TESTGATE` (pre-merge test gate), `REVIEWERS` (review headcount), and `PRCAP` (agent PR size cap).
3. **GitHub ingestion and calibration (`ingest/`, `api/`)**: Preloaded repos (`grafana/grafana`, `supabase/supabase`, `twentyhq/twenty`) are calibrated from 39 weeks of public PR history (26 weeks training, 13 weeks holdout). You can also paste any public `owner/repo` into the app to run a live server-side lookup via `api/twin.js`.
4. **Strict AI boundary (`api/`, `web/`)**: The engine owns every number. With no LLM configured, the app runs fully offline using four preset sentences, draggable chips on the DYNAMO cards, and templated explanations citing run IDs. When an OpenAI-compatible endpoint is set, the LLM only maps free-text questions to validated lever overrides or writes prose grounded in run outputs.

## How to run

Requires Node >= 22 and npm.

```sh
npm install
npm run dev -w web
```

Other workspace commands:

```sh
npm run verify      # TypeScript project build check (tsc -b) + Vitest suite
npm run build       # Compile all workspaces and build web/dist
npm run e2e         # Playwright end-to-end tests
npm run a11y        # Playwright + axe-core accessibility checks
npm run model:check -w engine -- engine/models/delivery.dyn
```

Optional environment variables (copy `.env.example` to `.env`; never commit secrets):

- `GITHUB_TOKEN` - server-side read-only token for public repos (used by `ingest` CLI commands and live `/api/twin` lookups).
- `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` - any OpenAI-compatible endpoint. Leave empty to run with AI off.

| Workspace | Role |
|---|---|
| `engine/` | DYNAMO parser, unit checker, deterministic interpreter, `.dyn` models |
| `ingest/` | GitHub GraphQL fetch, weekly series, calibration, backtest, scenarios |
| `api/` | Serverless functions: `/api/twin` lookup proxy, `/api/interpret`, `/api/explain` |
| `mcp/` | Local stdio MCP server (`list_repos`, `simulate`, `calibrate`, `compare`) |
| `web/` | Vite + React app (start screen, card editor, diagrams, Trust tab, `/?judge=1` tour) |

## Limits

- **Policy lab, not a forecaster**: Each preloaded repo is fitted on 26 weeks of history and scored on the next 13 unseen weeks against a naive 4-week-average forecast. In backtest v2, the twin **did not beat the naive forecast** overall on any of the three preloaded repos (verdict `does-not` on all three):
  - `grafana/grafana`: holdout merges MAPE 134.1% vs naive 138.4%; open PRs (WIP) MAPE 29.9% vs naive 8.2% (training: merges 28.4%, WIP 17.5%).
  - `supabase/supabase`: holdout merges MAPE 30.8% vs naive 18.6%; open PRs MAPE 62.2% vs naive 12.9% (training: merges 15.0%, WIP 60.8%).
  - `twentyhq/twenty`: holdout merges MAPE 18.4% vs naive 38.9%; open PRs MAPE 257.9% vs naive 26.0% (training: merges 20.3%, WIP 35.0%).
- **Holdout history (v1 -> v2)**: Because the holdout window was seen once in v1 (commit `cbfac4e`), v2 is not a fresh out-of-sample test. Changes between v1 and v2 were restricted to three structural defects: missing open PRs in the fetch, missing unmerged abandonment outflow in `delivery.dyn`, and missing training error/history fields. The Trust tab displays both v1 and v2 errors.
- **Pasted public repositories**: Live lookup (`api/twin.js`) reads every PR of a repository with up to 600 PRs in the 39-week window. A busier repository is read as a **fair sample**: the same number of PRs (15) from every week, through one GitHub search per week, and each sampled PR stands for the others of its week, so the twin runs at the repository's real volume (capped at 12,000 PRs). `vercel/next.js` (8,709 PRs), `rust-lang/rust` (11,348) and `microsoft/vscode` (25,230) opened in 8 to 40 seconds in our tests (the page promises 15 to 45). The answer says it is built from a sample and gives the reviewer change as a percentage. Rework links to PRs outside the sample are lost, so ghost work is undercounted there. Minimum 100 PRs and 20 merged PRs in training, a 50-second lookup deadline, a one-day cache, and a per-instance throttle of 6 uncached lookups per 10 minutes. Repos with fewer than 20 agent PRs pool agent multipliers from the three preloaded repos.
- **Measurement heuristics**: Agent PR counts are a lower bound (known bot logins and attribution footers). Ghost work (rework) counts merged PRs reverted or explicitly fixed within 30 days. `REVIEWERS` uses distinct authors of merged PRs as a proxy. The twin models the pipeline, never individual developers.

## How Kiro was used

Ghostflow was planned and mostly built with Kiro. The table below lists only the Kiro features evidenced in this repository.

| Feature | Path | Effect |
|---|---|---|
| Specs | `.kiro/specs/` (`dynamo-interpreter`, `twin-core`, `twin-app`, `resurrection-ui`, `decision-answer`, `pick-repos-zero-count`, `fetch-502`, `backtest-v2`) | Five feature specs and three bugfix specs defined requirements, designs, and tracked task checklists across engine, ingest, UI, and calibration fixes. |
| Steering | `.kiro/steering/` (`product.md`, `simulation-contract.md`, `structure.md`, `tech.md`, `dynamo-models.md`, `github-data.md`) | Always-on and file-matched rules enforced engine ownership of numbers, determinism, DYNAMO syntax, and honest backtesting. |
| Hooks | `.kiro/hooks/` (`engine-tests.json`, `protect-fixtures.json`, `task-gate.json`, `evidence-log.json`), `scripts/hooks/` | Ran engine tests on save, blocked agent writes under `engine/fixtures/` (exit 2), gated spec tasks with `npm run verify`, and configured stop logging. |
| Skills | `.kiro/skills/write-dyn-model/SKILL.md`, `.kiro/skills/calibrate-repo/SKILL.md` | Standardized `.dyn` model authoring (`model:check`, equilibrium, shock checks) and repo calibration/verdict reporting. |
| Custom agent | `.kiro/agents/model-reviewer.json` | Read-only reviewer with a shell allowlist (`model:check`, `test`, `verify`, `git diff/log/status`) that audited units, guarded drains, and calibration honesty. |
| MCP | `.kiro/settings/mcp.json`, `mcp/src/server.ts`, `mcp/src/tools.ts` | Registered the local stdio server `reality-twin` (`list_repos`, `simulate`, `calibrate`, `compare`) so Kiro could run scenarios with run IDs. |
| CLI | `kiro-cli chat --no-interactive` | Headless runs for the scaffold, MCP registration, resurrection-ui task batches, the backtest bugfix and `model-reviewer` reviews. |
| Crew | `twin-core` and `twin-app` task lists | Executed bounded batches of `twin-core` and `twin-app` spec tasks sequentially, verifying each subtask with `npm run verify`. |
| Property-based tests | 15 `*.property.test.ts` files across `engine/`, `ingest/`, `api/`, `web/` | `fast-check` suites tested parse round-trips, evaluation order, unit balance, conservation, determinism, guarded drains, calibration, snapshots, and scenario parity. |

## License

[MIT](LICENSE), copyright 2026 Anish Kumar.
