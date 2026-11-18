import type { RunSettings } from '../check/checked-model.ts';
import { hash } from '../hash/sha256.ts';
import { toHex, utf8 } from '../hash/utf8.ts';
import { compareCodeUnits } from '../text.ts';
import { ENGINE_SEMANTICS_VERSION } from '../version.ts';

/**
 * Run identity (requirements 10.2 and 10.3): the Model_Hash of a model and the Run_ID of a
 * run. Changing the canonical serialization changes every Run_ID, so it needs a new
 * Engine_Semantics_Version.
 */

export interface RunIdentity {
  readonly modelHash: string;
  /** The effective settings (requirement 7.1). */
  readonly settings: RunSettings;
  readonly seed: number;
  readonly overrides: readonly { readonly name: string; readonly value: number }[];
}

function sha256Hex(text: string): string {
  return toHex(hash(utf8(text)));
}

/** A number as the canonical serialization writes it: as `String(x)` does, with -0 as 0. */
function num(x: number): string {
  return Object.is(x, -0) ? '0' : String(x);
}

/** The Model_Hash: the SHA-256 digest of the UTF-8 bytes of the Normalized_Model_Text. */
export function modelHashOf(normalizedText: string): string {
  return sha256Hex(normalizedText);
}

/** The canonical serialization of a run (requirement 10.3), each line ending with `\n`. */
export function canonicalText(identity: RunIdentity): string {
  const { settings } = identity;
  const overrides = [...identity.overrides].sort((a, b) => compareCodeUnits(a.name, b.name));
  const lines = [
    identity.modelHash,
    `ENGINE=${ENGINE_SEMANTICS_VERSION}`,
    `DT=${num(settings.dt)}`,
    `LENGTH=${num(settings.length)}`,
    `PRTPER=${num(settings.prtper)}`,
    `PLTPER=${num(settings.pltper)}`,
    `SEED=${num(identity.seed)}`,
    ...overrides.map(({ name, value }) => `${name}=${num(value)}`),
  ];
  return lines.map((line) => `${line}\n`).join('');
}

/** The Run_ID: the SHA-256 digest of the UTF-8 bytes of the canonical serialization. */
export function runIdOf(identity: RunIdentity): string {
  return sha256Hex(canonicalText(identity));
}
