---
inclusion: fileMatch
fileMatchPattern: ["ingest/**", "api/**", "data/**"]
---
# GitHub data rules

- Public repositories only. Read-only. Never store anything beyond PR metadata needed for calibration.
- Server-side token only. Respect rate limits; back off on 403/429 with `retry-after`. Cache every response.
- Pull request fields we use: number, created_at, merged_at, closed_at, first review time, additions/deletions/changed files, author login and type, labels, body (only to detect agent footers and "fixes/reverts #N" links).
- **Agent PR** = author is a known agent account (configurable list, e.g. `Copilot`, `devin-ai-integration[bot]`) OR body contains a known agent attribution footer (configurable list). Always present this as a lower bound.
- **Rework (ghost work)** = a later PR that reverts or explicitly fixes an earlier merged PR (`Revert "..."`, `fixes #N`/`follow-up to #N` where #N is a PR), within 30 days. Document the heuristic in the UI.
- Time is bucketed in weeks (ISO weeks, UTC).
- Snapshots in `data/repos/` are written with sorted keys and `\n` line endings so they hash the same on every OS.
