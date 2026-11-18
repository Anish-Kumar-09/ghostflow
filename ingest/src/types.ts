/**
 * One closed or merged pull request, reduced to the fields that calibration uses. The record holds
 * no title or body: the body is read once at parse time for the footer and the links (requirement 2.6).
 */
export interface PrRecord {
  readonly number: number;
  /** ISO 8601 UTC. */
  readonly createdAt: string;
  readonly mergedAt: string | null;
  readonly closedAt: string | null;
  readonly firstReviewAt: string | null;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  /** GitHub login. `ghost` when GitHub returns no author. */
  readonly authorLogin: string;
  /** GraphQL `__typename` of the author, such as `User` or `Bot`. */
  readonly authorType: string;
  readonly labels: readonly string[];
  /** True when the body contains a configured agent footer. */
  readonly footerMatch: boolean;
  /** PR numbers the body names with `fixes #N` or `follow-up to #N`, sorted ascending and unique. */
  readonly refs: readonly number[];
  /** The quoted title of a `Revert "..."` PR, or null. */
  readonly revertsTitle: string | null;
}
