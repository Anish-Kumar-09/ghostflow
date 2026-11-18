import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTwinData } from '../../vite/build-twin-data.ts';
import type { TwinRepo } from '../data/types.ts';
import { checkModel } from './model.ts';

/** The recorded test data: the Delivery_Model text and the one fixture repository. Never `data/repos/`. */
const modelText = readFileSync(new URL('../../../engine/models/delivery.dyn', import.meta.url), 'utf8');
const FIXTURE_DIR = fileURLToPath(new URL('../../test-data/repos/', import.meta.url));

export function fixtureModelText(): string {
  return modelText;
}

export function fixtureTwin(): TwinRepo {
  const [repo] = buildTwinData(FIXTURE_DIR, modelText).repos;
  if (repo === undefined) throw new Error('The recorded fixture has no repository.');
  return repo;
}

export function fixtureModel() {
  return checkModel(modelText);
}
