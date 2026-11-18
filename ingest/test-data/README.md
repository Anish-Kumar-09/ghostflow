# Recorded test data

`pulls-page-1.json` and `pulls-page-2.json` are GraphQL `pullRequests` pages in the response shape that
`ingest/src/github/fetch-repo.ts` reads.

**These two pages were written by hand, not recorded from GitHub.** No `GITHUB_TOKEN` was available when
they were made, so no real repository was fetched. They use invented PR numbers and times. Replace them
with a recording of a small public repository once a token is available, and then rewrite this note.

Window used by the tests: `asOf` 2026-11-18, nine months. The Window starts Monday 2026-02-16, so the
lead-in cut-off is 2026-01-17. Page 1 holds PR 31, which is created after `asOf` and is dropped. Page 2
holds PR 19, which is older than the cut-off and ends paging.
