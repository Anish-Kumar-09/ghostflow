import type { PresetDef } from '../data/types.ts';

/** The what-if sentence of a preset: "What if " and its label with the first letter in lower case, with "we" where the label is an instruction, and a question mark. */
export function presetSentence(preset: Pick<PresetDef, 'label'>): string {
  const label = preset.label.trim();
  const clause = `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  // A label that is an instruction ("Cap PR size") needs a subject to read as a question.
  return `What if ${/^cap /.test(clause) ? 'we ' : ''}${clause}?`;
}

/** Lower case, blanks collapsed, and one final question mark or full stop dropped. */
function normalise(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[?.]$/, '')
    .trim();
}

/**
 * The preset whose sentence the text is, ignoring case, blanks and one final question mark. Without AI this is the whole of
 * the language the what-if box understands: there is no parser, so no sentence can be turned into an edit that a preset
 * does not already hold.
 */
export function matchPresetSentence(text: string, presets: readonly PresetDef[]): PresetDef | null {
  const wanted = normalise(text);
  if (wanted === '') return null;
  return presets.find((preset) => normalise(presetSentence(preset)) === wanted) ?? null;
}
