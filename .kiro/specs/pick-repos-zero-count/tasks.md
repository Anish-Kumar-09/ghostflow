# Tasks: pick-repos zero-count fix

- [x] 1. Write the regression tests first (they fail on the old code)
  - Query-string tests for the account search and the footer search; sum and exclusion test.
  - Unavailable-candidate and renamed-candidate tests.
  - `classify` test for `copilot-swe-agent` and `devin-ai-integration`.
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Fix config and classification
  - Add GraphQL logins to `agentAccounts` and the `agentSearchForms` mapping.
  - _Requirements: 1.4, 2.2, 3.2_

- [x] 3. Fix `pickRepos` and the CLI
  - App-form account searches, footer search with `-author:`, repository resolution, `{ picked, unavailable }`, lower-bound note.
  - _Requirements: 2.1, 2.3, 2.4, 3.1_

- [x] 4. Refresh `candidates.ts`
  - _Requirements: 2.5_

- [x] 5. Verify and record
  - `npm run verify` passes; run `npm run pick-repos -w ingest` once; paste the top 10 into `docs/kiro/log.md`; commit.
