# Design: pick-repos zero-count fix

## Root cause

`pickRepos` builds its search from `agentAccounts`, which holds classification logins. GitHub search accepts a different spelling for bot authors, and `pickRepos` never looked at `agentFooters`. Separately, the same logins do not match what GraphQL returns for fetched PRs.

Evidence (GraphQL, 2026-11-18): `author.login` is `copilot-swe-agent` and `devin-ai-integration`, both `__typename: "Bot"`. `repository(owner:"calcom", name:"cal.com")` resolves to `calcom/cal.diy`; a search on the old name returns 0 without an error. A missing repository returns a `NOT_FOUND` error.

## Changes

- `config.ts`: `agentAccounts` becomes `['copilot-swe-agent', 'Copilot', 'devin-ai-integration', 'devin-ai-integration[bot]']` (the last two of each pair stay for old data). New `agentSearchForms: Record<login, qualifier>` maps each login to its search form (`app/copilot-swe-agent`, `app/devin-ai-integration`). A login with no entry is searched quoted.
- `pick.ts`:
  - `agentSearchTerms(config)` returns the unique search forms, so aliases do not cause double searches.
  - `accountQuery(repo, form, since)` returns `repo:R is:pr author:<form> created:>=S`.
  - `footerQuery(repo, footers, forms, since)` returns `repo:R is:pr ("F1" OR "F2") in:body -author:<form>... created:>=S`.
  - `resolveRepo(repo)` runs `repository(owner,name){nameWithOwner}`. A GraphQL error, a null repository or a different `nameWithOwner` makes the candidate unavailable, with the message (`moved to calcom/cal.diy`).
  - `pickRepos` returns `{ picked, unavailable }`. A picked entry has `agentPrs`, `accountPrs` and `footerPrs`. Only errors that start with `GitHub GraphQL error:` mark a candidate unavailable; rate-limit and network failures still throw.
- `cli/pick-repos.ts`: prints the breakdown, a lower-bound note, and an "Unavailable" section.
- `candidates.ts`: remove `calcom/cal.com`; add `dotnet/runtime`.

## Testing

Recorded responses in `pick.test.ts` (no network):
- the exact query strings for account and footer searches (fail on the old `author:"Copilot"` strings);
- sum of account and footer counts, with agent authors excluded from the footer search;
- an unavailable candidate (GraphQL `NOT_FOUND`) and a renamed one (`nameWithOwner` differs), both listed apart from the ranking;
- `classify` marks `copilot-swe-agent` and `devin-ai-integration` records as agent PRs.
