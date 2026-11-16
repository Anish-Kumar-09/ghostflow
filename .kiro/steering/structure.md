---
inclusion: always
---
# Structure

```
engine/        DYNAMO parser, unit checker, interpreter (pure TS, no I/O)
engine/models/ .dyn model files (DYNAMO syntax)
engine/fixtures/ reference runs; never edited by agents (guarded by a hook)
ingest/        GitHub fetch, snapshot writer, calibration and backtest
data/repos/    preloaded repo snapshots + calibrated parameters (generated)
api/           serverless functions: github proxy, explain
mcp/           MCP server exposing simulate / calibrate / compare to Kiro
web/           Vite + React app
docs/          PLAN.md, write-up, docs/kiro/ evidence log
```

Rules:
- `engine/` imports nothing from other workspaces. Everything else may import `engine/`.
- One responsibility per module. Files over ~300 lines get split.
- Generated data goes in `data/`, never hand-edited.
- Every spec task ends with tests passing (`npm test`) and typecheck clean (`npm run typecheck`).
