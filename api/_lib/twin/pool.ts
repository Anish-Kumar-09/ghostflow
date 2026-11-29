import { join } from 'node:path';
import { readAllSnapshots, type Snapshot } from '@reality-twin/ingest';

export type PoolFn = () => readonly Snapshot[];

/**
 * The preloaded Snapshots, read once per instance and then kept (design, "Pool for agent multipliers"). The reader is
 * injected so tests never touch `data/repos/`.
 */
export function createPool(read: () => readonly Snapshot[]): PoolFn {
  let cached: readonly Snapshot[] | undefined;
  return () => {
    cached ??= read();
    return cached;
  };
}

/**
 * Production pool: `data/repos/*.json` under the working directory, which is the project root both locally and on
 * the platform (`vercel.json` ships the files with `includeFiles`).
 */
export const defaultPool: PoolFn = createPool(() => readAllSnapshots(join(process.cwd(), 'data', 'repos')));
