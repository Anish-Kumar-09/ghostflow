# Tasks: fetch HTTP 502 fix

- [x] 1. Write the regression tests first (they fail on the old code)
  - Retry schedule and statuses in `graphql.test.ts`; adaptive page size, exhaustion error, equal Snapshot and de-duplication in `fetch-repo.test.ts`; truncated cache file in `cache.test.ts`.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Retry 502, 503 and 504 in `postGraphQL`
  - _Requirements: 2.1, 3.1, 3.2_

- [x] 3. Adaptive page size, de-duplication and `labels(first: 10)` in `fetchRepo`
  - _Requirements: 2.2, 2.3, 2.4, 2.6, 3.3, 3.4_

- [x] 4. Make the cache write atomic and tolerate a bad file
  - _Requirements: 2.5_

- [x] 5. Verify and commit
  - `npm run verify` passes; commit `Fix fetch HTTP 502 on large pages (bugfix spec)`.
