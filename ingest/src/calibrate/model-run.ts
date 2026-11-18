import type { RunError, RunResult } from '@reality-twin/engine';
import { runDelivery } from '../model/delivery.ts';
import { weeklyOutputs, type WeeklyOutputs } from './metrics.ts';

/** The three start-state constants of the Delivery_Model (criterion 3.4). */
export interface StartConstants {
  readonly BKLG0: number;
  readonly REV0: number;
  readonly GHOST0: number;
}

export type WindowRun =
  | { readonly ok: true; readonly result: RunResult; readonly weekly: WeeklyOutputs }
  | { readonly ok: false; readonly error: RunError };

/**
 * Runs the Delivery_Model for `weeks` weeks on a weekly series of New_Work (`USEARR=1`), from a start state, with
 * the given constants, and reads the weekly merges and open WIP. Every fit step and the backtest go through here,
 * so every evaluation is an engine run of the model file (criterion 4.2). dt replaces the DT of the model file; only tests set it.
 */
export function runWindow(
  constants: Readonly<Record<string, number>>,
  start: StartConstants,
  arrivals: readonly number[],
  weeks: number,
  dt?: number,
): WindowRun {
  const outcome = runDelivery({
    arrivals,
    length: weeks,
    ...(dt === undefined ? {} : { dt }),
    prtper: 0,
    pltper: 0,
    overrides: { ...constants, ...start, USEARR: 1 },
  });
  if (!outcome.ok) return { ok: false, error: outcome.error };
  return { ok: true, result: outcome.result, weekly: weeklyOutputs(outcome.result, weeks) };
}
