import { DEFAULT_CONFIG } from '../config.ts';
import { DAY_MS, dateMs } from '../dates.ts';
import type { PrRecord } from '../types.ts';
import { defaultHttp, defaultSleep, postGraphQL, type GithubDeps } from './graphql.ts';
import { LEAD_IN_DAYS, windowStartFor, type FetchOptions } from './fetch-repo.ts';
import { parsePr, type RawPr } from './parse-pr.ts';

/** PRs read per week when a repository is too busy to read in full. 15 a week over 43 weeks is at most 645 PRs. */
export const SAMPLE_PER_WEEK = 15;
/** The most PRs a sampled twin stands for, so calibration fits inside the function's time limit. */
export const SAMPLE_MAX_EXPANDED = 12_000;
/** Weeks asked in one GraphQL request (one aliased `search` per week). Requests run at the same time. */
export const SAMPLE_WEEKS_PER_REQUEST = 3;

const PR_FIELDS = `number title body createdAt mergedAt closedAt additions deletions changedFiles
author { login __typename } labels(first: 10) { nodes { name } } reviews(first: 1) { nodes { submittedAt } }`;

export interface SampledFetch {
  /**
   * The sampled PRs, each repeated so that a week's copies add up to GitHub's count of that week (scaled down to
   * SAMPLE_MAX_EXPANDED in all). Copies get new numbers; the first copy keeps the real one. Newest number first.
   */
  readonly records: PrRecord[];
  /** Distinct PRs actually read. */
  readonly readCount: number;
  /** Every PR GitHub counts in the same weeks: what the sample stands for. */
  readonly totalCount: number;
  readonly perWeek: number;
}

interface WeekRange {
  readonly from: string;
  readonly to: string;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Seven-day ranges (inclusive dates) from the lead-in cut-off to `asOf`. */
export function sampleWeeks(asOf: string, sinceMonths: number): WeekRange[] {
  const cutoffMs = dateMs(windowStartFor(asOf, sinceMonths)) - LEAD_IN_DAYS * DAY_MS;
  const lastMs = dateMs(asOf);
  const weeks: WeekRange[] = [];
  for (let start = cutoffMs; start <= lastMs; start += 7 * DAY_MS) {
    weeks.push({ from: isoDay(start), to: isoDay(Math.min(start + 6 * DAY_MS, lastMs)) });
  }
  return weeks;
}

/** One request: an aliased GitHub search per week, each returning the week's PR count and its first `perWeek` PRs. */
export function sampleQuery(owner: string, name: string, weeks: readonly WeekRange[], perWeek: number): string {
  const parts = weeks.map((week, index) => {
    const search = JSON.stringify(`repo:${owner}/${name} is:pr created:${week.from}..${week.to}`);
    return `w${index}: search(query: ${search}, type: ISSUE, first: ${perWeek}) { issueCount nodes { ... on PullRequest { ${PR_FIELDS} } } }`;
  });
  return `query Sample { ${parts.join(' ')} }`;
}

interface SearchResult {
  readonly issueCount: number;
  readonly nodes: readonly (RawPr | Record<string, never>)[];
}

/**
 * Reads a fair sample of a busy repository: the same number of PRs from every week of the window, plus GitHub's count
 * of all PRs in those weeks. A calibrated twin of the sample is a scale model of the team: its weeks and percentages
 * carry over, its PR and reviewer counts are for the sample.
 */
export async function fetchSampled(
  owner: string,
  name: string,
  sinceMonths = 9,
  asOf: string = new Date().toISOString().slice(0, 10),
  options: FetchOptions & { readonly perWeek?: number } = {},
): Promise<SampledFetch> {
  const config = options.config ?? DEFAULT_CONFIG;
  const perWeek = options.perWeek ?? SAMPLE_PER_WEEK;
  const deps: GithubDeps = {
    token: options.token ?? process.env.GITHUB_TOKEN,
    http: options.http ?? defaultHttp,
    sleep: options.sleep ?? defaultSleep,
    cacheDir: config.cacheDir,
  };
  const weeks = sampleWeeks(asOf, sinceMonths);
  const batches: WeekRange[][] = [];
  for (let i = 0; i < weeks.length; i += SAMPLE_WEEKS_PER_REQUEST) batches.push(weeks.slice(i, i + SAMPLE_WEEKS_PER_REQUEST));

  const answers = await Promise.all(batches.map((batch) => postGraphQL(sampleQuery(owner, name, batch, perWeek), {}, deps)));

  const cutoffMs = dateMs(windowStartFor(asOf, sinceMonths)) - LEAD_IN_DAYS * DAY_MS;
  const endMs = dateMs(asOf) + DAY_MS;
  const byNumber = new Map<number, PrRecord>();
  const weeksRead: { count: number; records: PrRecord[] }[] = [];
  let totalCount = 0;
  answers.forEach((json, batchIndex) => {
    const data = (json as { data?: Record<string, SearchResult | null> } | null)?.data;
    const batch = batches[batchIndex] ?? [];
    if (data === undefined || data === null) throw new Error(`Repository ${owner}/${name} was not found or is not public.`);
    batch.forEach((_, index) => {
      const result = data[`w${index}`];
      if (result === null || result === undefined) throw new Error(`GitHub search gave no answer for ${owner}/${name}.`);
      totalCount += result.issueCount;
      const week: PrRecord[] = [];
      for (const node of result.nodes) {
        if (!('number' in node)) continue;
        const raw = node as RawPr;
        const createdMs = Date.parse(raw.createdAt);
        if (createdMs < cutoffMs || createdMs >= endMs || byNumber.has(raw.number)) continue;
        const record = parsePr(raw, config);
        byNumber.set(raw.number, record);
        week.push(record);
      }
      weeksRead.push({ count: result.issueCount, records: week });
    });
  });
  const scale = Math.min(1, SAMPLE_MAX_EXPANDED / Math.max(1, totalCount));
  const expanded: PrRecord[] = [];
  for (const week of weeksRead) {
    const n = week.records.length;
    if (n === 0) continue;
    const target = Math.max(n, Math.round(week.count * scale));
    week.records.forEach((record, index) => {
      const copies = Math.floor(target / n) + (index < target % n ? 1 : 0);
      for (let copy = 0; copy < copies; copy++) expanded.push(copy === 0 ? record : { ...record, number: record.number * 1000 + copy });
    });
  }
  return { records: expanded.sort((a, b) => b.number - a.number), readCount: byNumber.size, totalCount, perWeek };
}
