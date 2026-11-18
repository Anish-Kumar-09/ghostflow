import { check, parse, type CheckedModel } from '@reality-twin/engine';

/** Parses and checks the Delivery_Model text once. Throws when the text has Diagnostics, because the file is ours. */
export function checkModel(modelText: string): CheckedModel {
  const parsed = parse(modelText);
  if (!parsed.ok) {
    throw new Error(`delivery.dyn has parse Diagnostics: ${parsed.diagnostics.map((d) => `${d.line}:${d.column} ${d.code}`).join('; ')}`);
  }
  const checked = check(parsed);
  if (!checked.ok) {
    throw new Error(`delivery.dyn has check Diagnostics: ${checked.diagnostics.map((d) => `${d.line}:${d.column} ${d.code}`).join('; ')}`);
  }
  return checked.model;
}
