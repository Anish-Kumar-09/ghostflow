# Design: fetch HTTP 502 fix

## Root cause

GitHub's GraphQL gateway returns 502 when a query is too expensive to finish in time: 100 PRs times nested connections, worse when PR bodies are large. The failure is transient and depends on load and on the page's content. The client treats it as fatal and repeats the identical expensive request on every rerun.

## Changes

- `github/graphql.ts`
  - `RETRYABLE_SERVER_STATUSES = [502, 503, 504]`, `SERVER_ERROR_ATTEMPTS = 4`, `SERVER_BACKOFF_SECONDS = [2, 4, 8]`.
  - A separate attempt counter for server errors, so it does not share a budget with rate limits.
  - After the last attempt it throws `GitHubServerError` (extends `Error`, has `status`). Its message keeps the old form: `GitHub responded with HTTP 502 after 4 attempts.`
- `github/fetch-repo.ts`
  - The page size becomes a query variable `$first`, so it is part of the cache key. `PAGE_SIZES = [50, 25, 12, 6]`. `labels(first: 10)`.
  - The loop keeps `sizeIndex`. On `GitHubServerError` it moves to the next size and repeats the same cursor; at the end of the list it throws `GitHub kept answering HTTP <status> for the page after cursor "<c>" (first page when none) at page size 6.` The size stays for later pages.
  - Records are collected in a `Map` by PR number, then returned sorted by number, newest first. A PR seen twice keeps its first copy.
- `github/cache.ts`: `writeCached` writes to `<key>.json.tmp` and renames; `readCached` returns `undefined` when the file does not parse.

## Why this keeps the Snapshot identical

Cursor paging returns the same PR sequence at any size, and the cut-off rule depends only on that sequence. The result is keyed and sorted by PR number, so the page boundaries do not show in the output. `buildSnapshot` already sorts by number.

## Cache and partial pages

Only a 200 without GraphQL `errors` is written. A 502 never reaches the cache. Because `first` is in the request body, a page cached at size 25 is never served for a request at size 50. The old cache entries (query text with `first: 100`) are never hit again and are harmless.

## Testing (fake HTTP, no sleeping)

- Fake that serves a virtual PR list by cursor and size, and answers 502 above a given size. Fetch with failures at 50 equals the no-failure fetch (records and `buildSnapshot` output); later pages keep size 25; the failing page was tried 4 times at 50 first.
- 502 at every size: error names the cursor and size 6; requests are 4 per size.
- Backoff: sleeps are exactly `[2, 4, 8]`; 502, 503 and 504 each retry; a 500 or 404 does not.
- Overlapping pages: a PR repeated across pages appears once.
- Cache: a truncated file is a miss; no `.tmp` is left after a write.
