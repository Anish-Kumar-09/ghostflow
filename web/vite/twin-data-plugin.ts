import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { DATA_REPOS_DIR } from '@reality-twin/ingest';
import { buildTwinData } from './build-twin-data.ts';

/** The module id the app imports. Vite resolves it to a virtual module, served at build time only. */
export const TWIN_DATA_ID = 'virtual:twin-data';
const RESOLVED_ID = `\0${TWIN_DATA_ID}`;

const MODEL_PATH = new URL('../../engine/models/delivery.dyn', import.meta.url);

export interface TwinDataPluginOptions {
  /** The folder of Snapshots and Calibration_Files. Defaults to `data/repos/`. */
  readonly dir?: string;
}

/**
 * Serves `virtual:twin-data`: the counts and calibrations of every preloaded repository and the model text, read at
 * build time. The browser never reads a file. A bad or missing data file fails the build with the file named.
 */
export function twinDataPlugin(options: TwinDataPluginOptions = {}): Plugin {
  const dir = options.dir ?? DATA_REPOS_DIR;
  return {
    name: 'reality-twin-data',
    resolveId(id) {
      return id === TWIN_DATA_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const modelText = readFileSync(MODEL_PATH, 'utf8');
      const data = buildTwinData(dir, modelText);
      return `export default ${JSON.stringify(data)};\n`;
    },
  };
}
