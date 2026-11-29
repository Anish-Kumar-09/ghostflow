/**
 * The reply of `GET /api/twin` and its guard. Pure: no Node API, no I/O. The browser checks every reply with
 * `isTwinReply` before the engine sees it, and the function's tests check what it sends with the same guard.
 */
import { ENGINE_SEMANTICS_VERSION } from '@reality-twin/engine';
import type { RepoSummary } from '@reality-twin/ingest';

export const LOOKUP_CODES = [
  'bad-name',
  'not-found',
  'private',
  'too-few',
  'too-busy',
  'rate-limited',
  'slow-down',
  'timeout',
  'unavailable',
  'failed',
] as const;
export type LookupCode = (typeof LOOKUP_CODES)[number];

/** The limits of a Lookup (design, "Decisions"). `maxPrs` is 600, not the design's first 3,000: measured
 * GraphQL pages of 100 took 1.9 to 8.3 s each, not 1 to 1.5 s (docs/kiro/log.md, 2026-11-29). */
export const LIMITS = {
  weeks: 39,
  maxPrs: 600,
  minPrs: 100,
  minTrainingMerged: 20,
  deadlineMs: 50_000,
  maxDurationS: 60,
  cacheSeconds: 86_400,
  perClient: 6,
  perClientWindowMs: 600_000,
} as const;

export interface TwinNotice {
  readonly windowStart: string;
  readonly asOf: string;
  readonly prCount: number;
}

export type TwinReply =
  | { readonly status: 'ok'; readonly summary: RepoSummary; readonly notice: TwinNotice }
  | { readonly status: 'error'; readonly code: LookupCode; readonly message: string; readonly retryAfterSeconds?: number };

export type TwinOkReply = Extract<TwinReply, { status: 'ok' }>;
export type TwinErrorReply = Extract<TwinReply, { status: 'error' }>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function isPreset(value: unknown): boolean {
  if (!isObject(value) || !isText(value.id) || !isText(value.label) || !isObject(value.overrides)) return false;
  return Object.values(value.overrides).every(isFiniteNumber);
}

function isCalibration(value: unknown, repo: string): boolean {
  if (!isObject(value)) return false;
  if (value.repo !== repo || value.engineVersion !== ENGINE_SEMANTICS_VERSION) return false;
  if (!isObject(value.constants) || !Object.values(value.constants).every(isFiniteNumber)) return false;
  if (!isObject(value.forecast) || !Object.values(value.forecast).every(isFiniteNumber)) return false;
  if (!isObject(value.start) || !isObject(value.start.training) || !isObject(value.start.holdout)) return false;
  if (!isObject(value.settings) || !isCount(value.settings.trainWeeks) || !isCount(value.settings.holdoutWeeks)) return false;
  if (!isObject(value.holdoutError) || !isObject(value.baselineError) || !isObject(value.trainingError)) return false;
  if (value.verdict !== 'beats-baseline' && value.verdict !== 'does-not') return false;
  if (!Array.isArray(value.pooled) || !value.pooled.every(isText) || !isCount(value.pooledFrom)) return false;
  if (!Array.isArray(value.history) || !isText(value.historyNote)) return false;
  return isObject(value.runIds) && isText(value.runIds.training) && isText(value.runIds.holdout);
}

/** True when `value` is a reply of the shape above, made by this engine version, with finite constants only. */
export function isTwinReply(value: unknown): value is TwinReply {
  if (!isObject(value)) return false;
  if (value.status === 'error') {
    const code = value.code;
    if (!isText(code) || !(LOOKUP_CODES as readonly string[]).includes(code) || !isText(value.message)) return false;
    return value.retryAfterSeconds === undefined || isCount(value.retryAfterSeconds);
  }
  if (value.status !== 'ok') return false;
  const summary = value.summary;
  const notice = value.notice;
  if (!isObject(summary) || !isObject(notice)) return false;
  if (!isText(summary.repo) || !isText(summary.asOf) || !isText(summary.windowStart)) return false;
  if (!isCount(summary.prCount) || !isCount(summary.agentPrCount) || !isCount(summary.reworkPrCount)) return false;
  if (!isFiniteNumber(summary.agentShare)) return false;
  if (!Array.isArray(summary.presets) || summary.presets.length === 0 || !summary.presets.every(isPreset)) return false;
  if (!isCalibration(summary.calibration, summary.repo)) return false;
  return isText(notice.windowStart) && isText(notice.asOf) && isCount(notice.prCount);
}
