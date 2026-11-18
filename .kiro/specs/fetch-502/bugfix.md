# Bugfix: `fetch` fails with HTTP 502 on real repositories

## Introduction

`npm run fetch -w ingest -- twentyhq/twenty` (also supabase/supabase and grafana/grafana) failed on 2026-11-18 with `GitHub responded with HTTP 502.` on every rerun. twenty always stopped at the same page. Small probe queries (10, 50 and 100 PRs without nested fields) succeeded, so the endpoint was up. This blocks twin-core task 7.

## Current behavior

1.1 WHEN GitHub answers a GraphQL request with HTTP 502, 503 or 504 THEN `postGraphQL` throws at once. It retries only 403 and 429.
1.2 WHEN a page of 100 PRs with nested `labels(first: 20)` and `reviews(first: 1)` is too expensive for GitHub's gateway to finish in time THEN it answers 502, and `fetchRepo` asks for the same 100 again on every rerun, so the fetch can never get past that page.
1.3 WHEN a cache file is cut short (a crash while writing) THEN `readCached` throws a JSON error and the fetch cannot continue until the file is deleted by hand.

## Expected behavior

2.1 `postGraphQL` SHALL retry 502, 503 and 504 with bounded exponential backoff of 2, 4 and 8 seconds (at most 4 attempts), waiting through the injected `sleep`. After the last attempt it SHALL fail with an error that carries the HTTP status.
2.2 `fetchRepo` SHALL start with a page size of 50. WHEN a page still fails after its retries THEN it SHALL halve the size for that page (50, 25, 12, 6) and try the same cursor again, and SHALL keep the size that worked for later pages. It SHALL fail only when a page fails at size 6.
2.3 The failure at the smallest size SHALL name the page cursor and the last page size.
2.4 The records returned SHALL be sorted by PR number, newest first, and de-duplicated by PR number, so the Snapshot is identical whatever page sizes were used.
2.5 The cache SHALL hold only complete, parsed 200 responses, keyed by the exact request including the page size. A cache file that does not parse SHALL count as a miss, and files SHALL be written so a crash cannot leave a partial one.
2.6 The query SHALL ask for at most `labels(first: 10)`.

## Unchanged behavior

3.1 A 403 or 429 still waits `retry-after` (60 s when absent) and fails on the sixth consecutive limited response.
3.2 Other non-200 statuses (400, 401, 404 and so on) and GraphQL `errors` still fail at once with the same messages.
3.3 A missing token still fails before any request; a repeated `fetchRepo` call with the same arguments still makes no request.
3.4 Paging still stops at the first PR older than the cut-off and drops PRs created after `asOf`.
3.5 Tests use fake HTTP and make no network calls.
