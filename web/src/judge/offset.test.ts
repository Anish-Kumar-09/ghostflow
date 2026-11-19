import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles/judge.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The rules of the file with their selector and body, media queries flattened to the rule inside them. */
function rules(): { readonly media: string | null; readonly selector: string; readonly body: string }[] {
  const found: { media: string | null; selector: string; body: string }[] = [];
  const pattern = /(@media[^{]+)\{|([^{}@]+)\{([^{}]*)\}/g;
  let media: string | null = null;
  let depth = 0;
  for (let match = pattern.exec(css); match !== null; match = pattern.exec(css)) {
    if (match[1] !== undefined) {
      media = match[1].trim();
      depth = 1;
    } else if (match[2] !== undefined && match[3] !== undefined) {
      found.push({ media: depth > 0 ? media : null, selector: match[2].trim(), body: match[3] });
    }
    if (depth > 0 && css[pattern.lastIndex] === '\n' && css[pattern.lastIndex + 1] === '}') {
      depth = 0;
      media = null;
    }
  }
  return found;
}

describe('the offset under the sticky judge guide', () => {
  const offsetRules = rules().filter((rule) => rule.body.includes('scroll-margin-top'));

  it('puts the measured guide height, plus a gap, on every focus target, heading, chart and ghost lane', () => {
    expect(offsetRules.length).toBeGreaterThanOrEqual(2);
    for (const rule of offsetRules) {
      for (const part of ["[tabindex='-1']", 'h2', 'h3', 'figure.chart', '.ghost-lane']) expect(rule.selector).toContain(part);
      expect(rule.selector.startsWith('.judge-content')).toBe(true);
      expect(rule.body).toMatch(/scroll-margin-top:\s*calc\(var\(--judge-banner-h,\s*[\d.]+rem\)\s*\+\s*1rem\)/);
    }
  });

  it('has a larger fallback below 560 px, where the guide is taller, for the moment before it is measured', () => {
    const wide = offsetRules.find((rule) => rule.media === null);
    const narrow = offsetRules.find((rule) => rule.media !== null && rule.media.includes('560px'));
    const fallback = (body: string | undefined): number => Number(/var\(--judge-banner-h,\s*([\d.]+)rem\)/.exec(body ?? '')?.[1]);
    expect(wide).toBeDefined();
    expect(narrow).toBeDefined();
    expect(fallback(narrow?.body)).toBeGreaterThan(fallback(wide?.body));
  });

  it('keeps the guide sticky at the top, which is what the offset is for', () => {
    const guide = rules().find((rule) => rule.selector === '.judge-guide' && rule.media === null);
    expect(guide?.body).toMatch(/position:\s*sticky/);
    expect(guide?.body).toMatch(/top:\s*0/);
  });
});
