import { describe, expect, it } from 'vitest';
import { fixtureTwin } from '../app.testutil.ts';
import { matchPresetSentence, presetSentence } from './preset-sentence.ts';

const presets = fixtureTwin().presets;

describe('presetSentence and matchPresetSentence (criterion 6.3)', () => {
  it('builds "What if" and the label with a lower-case first letter and a question mark', () => {
    const gate = presets.find((preset) => preset.id === 'agents-40-test-gate');
    expect(presetSentence(gate ?? presets[0]!)).toBe('What if agents write 40% of PRs, plus a test gate?');
    expect(presetSentence({ label: 'Cap PR size' })).toBe('What if we cap PR size?');
  });

  it('matches each preset sentence ignoring case, blanks and the final question mark', () => {
    for (const preset of presets) {
      const sentence = presetSentence(preset);
      expect(matchPresetSentence(sentence, presets)?.id).toBe(preset.id);
      expect(matchPresetSentence(`  ${sentence.toUpperCase().replace(/ /g, '   ')}  `, presets)?.id).toBe(preset.id);
      expect(matchPresetSentence(sentence.replace(/\?$/, ''), presets)?.id).toBe(preset.id);
    }
  });

  it('matches nothing else', () => {
    expect(matchPresetSentence('', presets)).toBeNull();
    expect(matchPresetSentence('What if agents write 55% of PRs?', presets)).toBeNull();
    expect(matchPresetSentence('agents write 40% of PRs and more', presets)).toBeNull();
  });
});
