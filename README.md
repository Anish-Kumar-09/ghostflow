# Reality Twin

A revived 1959 simulation engine that shows what AI coding agents will do to your team â€” before you roll them out.

## What it is

A digital twin of a software team's delivery pipeline, calibrated from a public GitHub repository's pull-request history. Ask a what-if ("agents write 40% of our PRs"), and the engine runs baseline against scenario and shows lead time, review queue, and ghost work (rework that returns after merge).

## Why DYNAMO (resurrection)

DYNAMO is Jay Forrester's 1959 system-dynamics language from MIT, built for Industrial Dynamics. The engine in this repo is a TypeScript interpreter that keeps the original syntax (`L`, `R`, `A`, `C`, `N` equations and `.J/.K/.JK/.KL` time subscripts), unit-checked and deterministic.

## Quick start

Requires Node 22 and npm.

```sh
npm install
npm test
npm run typecheck
```

Copy `.env.example` to `.env` and fill in the variables when the ingest and API workspaces need them.

| Workspace | Purpose |
|---|---|
| `engine/` | DYNAMO parser, unit checker, interpreter |
| `ingest/` | GitHub fetch, snapshots, calibration and backtest |
| `api/` | Serverless functions: GitHub proxy, explain |
| `mcp/` | MCP server exposing simulate / calibrate / compare |
| `web/` | Vite + React app |

## How Kiro was used

Evidence for each Kiro feature (steering, hooks, specs, MCP, CLI, IDE, Crew) is collected in [docs/kiro/](docs/kiro/). The running log is [docs/kiro/log.md](docs/kiro/log.md).

## Potential Impact

- TBD

## Technological Implementation

- TBD

## Design

- TBD

## Innovation

- TBD

## Presentation

- TBD

## License

[MIT](LICENSE), copyright 2026 Anish Kumar.
