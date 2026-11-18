# Bugfix: `pick-repos` reports 0 agent PRs for every candidate

## Introduction

`npm run pick-repos -w ingest` (2026-11-18, real GitHub, token present) printed `0 agent PRs` for all ten top candidates. A zero everywhere is a dead measurement. Checked by hand against GitHub with `created:>=2026-01-17`.

## Current behavior

1.1 WHEN `pickRepos` searches an agent account THEN it uses `author:"Copilot"` and `author:"devin-ai-integration[bot]"`, which GitHub search matches to nothing. Bot authors need the app form: `author:app/copilot-swe-agent` finds 17 PRs in twentyhq/twenty and 4 in vercel/next.js.
1.2 WHEN `pickRepos` counts a candidate THEN it ignores `agentFooters`, although `classify` counts them. `"Generated with Claude Code" in:body` finds 226 PRs in twentyhq/twenty, 324 in supabase/supabase and 122 in vercel/next.js.
1.3 WHEN GitHub cannot search a candidate (`calcom/cal.com` was renamed to `calcom/cal.diy`; REST says "Validation Failed", GraphQL answers 0) THEN the repository is counted as 0 with no sign that it was unavailable.
1.4 WHEN `classify` reads a fetched record THEN it compares `authorLogin` with `Copilot` and `devin-ai-integration[bot]`. GraphQL returns `author.login` as `copilot-swe-agent` and `devin-ai-integration` (type `Bot`), so fetched agent-account PRs are not classified as agent PRs. This is the evidence check the brief asked for: the classification config is wrong too.

## Expected behavior

2.1 `pickRepos` SHALL count, per candidate, PRs from the agent accounts (searched in app form) plus PRs whose body contains a configured footer, excluding agent-account authors from the footer search so nothing is counted twice.
2.2 A config mapping SHALL give each classification login its search form, and the default accounts SHALL include the logins GraphQL returns.
2.3 A candidate that GitHub rejects, cannot resolve, or has moved to another name SHALL be listed as unavailable with GitHub's message, and SHALL not appear in the ranking.
2.4 The printed output SHALL say the count is a lower bound.
2.5 `candidates.ts` SHALL drop `calcom/cal.com`, stay near 30 active public repositories, and include twentyhq/twenty, supabase/supabase and vercel/next.js.

## Unchanged behavior

3.1 Ranking stays highest count first with `owner/name` as the tie-break, limited to the first N.
3.2 Previously classified logins (`Copilot`, `devin-ai-integration[bot]`) keep classifying as agents.
3.3 The CLI stays read-only. Tests use recorded responses and make no network calls.
