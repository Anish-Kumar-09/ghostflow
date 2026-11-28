import { describe, expect, it } from 'vitest';
import { clampYear, ERA_FIRST, ERA_LAST, eraStage, eraText } from './era.ts';

describe('eraStage (criterion 1.5)', () => {
  it('shows the Printout alone at 1959', () => {
    expect(eraStage(1959)).toEqual({ year: 1959, printout: 1, diagram: 0, tokens: 0, name: '1959' });
    expect(eraText(1959)).toBe('1959, line-printer plot');
  });

  it('shows both with the weight shifting at 1990', () => {
    const stage = eraStage(1990);
    expect(stage.name).toBe('between');
    expect(stage.printout).toBeGreaterThan(0);
    expect(stage.printout).toBeLessThan(1);
    expect(stage.diagram).toBeGreaterThan(0);
    expect(stage.diagram).toBeLessThan(1);
    expect(eraText(1990)).toBe('1990, line-printer plot fading into the live diagram');
  });

  it('shows the diagram alone at 2026', () => {
    expect(eraStage(2026)).toEqual({ year: 2026, printout: 0, diagram: 1, tokens: 1, name: '2026' });
    expect(eraText(2026)).toBe('2026, live diagram');
  });

  it('never leaves a year with neither picture, and keeps the year whole and in range', () => {
    for (let year = ERA_FIRST; year <= ERA_LAST; year += 1) {
      const stage = eraStage(year);
      expect(stage.printout + stage.diagram).toBeGreaterThan(0);
    }
    expect(clampYear(1900)).toBe(ERA_FIRST);
    expect(clampYear(2100.4)).toBe(ERA_LAST);
    expect(clampYear(1990.6)).toBe(1991);
    expect(clampYear(Number.NaN)).toBe(ERA_LAST);
  });
});
