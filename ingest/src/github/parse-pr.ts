import type { IngestConfig } from '../config.ts';
import { sha256Hex } from '../hash.ts';
import type { PrRecord } from '../types.ts';

/** One `pullRequests` node as GraphQL returns it for the query in `fetch-repo.ts`. */
export interface RawPr {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly createdAt: string;
  readonly mergedAt: string | null;
  readonly closedAt: string | null;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly author: { readonly login: string; readonly __typename: string } | null;
  readonly labels: { readonly nodes: readonly { readonly name: string }[] };
  readonly reviews: { readonly nodes: readonly { readonly submittedAt: string }[] };
}

const FIX_REFERENCE = /\b(?:fixes|follow-up to)\s+#(\d+)/gi;
const REVERT_TITLE = /^Revert "(.*)"$/;

/**
 * Turns one raw node into a PR record. The body is read here for the footer and the links, and then
 * dropped. The title is kept only as a hash, and a revert's quoted title is kept only as a hash too.
 */
export function parsePr(raw: RawPr, config: Pick<IngestConfig, 'agentFooters'>): PrRecord {
  const body = raw.body ?? '';
  const lowered = body.toLowerCase();
  const refs = [...new Set([...body.matchAll(FIX_REFERENCE)].map((match) => Number(match[1])))].sort((a, b) => a - b);
  const quoted = REVERT_TITLE.exec(raw.title)?.[1];
  return {
    number: raw.number,
    createdAt: raw.createdAt,
    mergedAt: raw.mergedAt,
    closedAt: raw.closedAt,
    firstReviewAt: raw.reviews.nodes[0]?.submittedAt ?? null,
    additions: raw.additions,
    deletions: raw.deletions,
    changedFiles: raw.changedFiles,
    authorLogin: raw.author?.login ?? 'ghost',
    authorType: raw.author?.__typename ?? 'Ghost',
    labels: raw.labels.nodes.map((label) => label.name),
    footerMatch: config.agentFooters.some((footer) => lowered.includes(footer.toLowerCase())),
    refs,
    titleHash: sha256Hex(raw.title),
    revertsTitleHash: quoted === undefined ? null : sha256Hex(quoted),
  };
}
