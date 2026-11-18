import { describe, expect, it } from 'vitest';
import { hrefOf, parseLocation, type AppLocation } from './router.ts';

describe('parseLocation (criterion 1.2)', () => {
  it('reads the landing page, a twin view and the judge path', () => {
    expect(parseLocation('/', '')).toEqual({ screen: 'landing' });
    expect(parseLocation('/twin/o/n', '')).toEqual({ screen: 'twin', repo: 'o/n' });
    expect(parseLocation('/?judge=1&repo=o/n&step=2', '?judge=1&repo=o/n&step=2')).toEqual({ screen: 'judge', repo: 'o/n', step: 2 });
    expect(parseLocation('/', '?judge=1&repo=o/n&step=2')).toEqual({ screen: 'judge', repo: 'o/n', step: 2 });
  });

  it('defaults the judge step to 1 and the repository to none, and clamps a bad step', () => {
    expect(parseLocation('/', '?judge=1')).toEqual({ screen: 'judge', repo: null, step: 1 });
    expect(parseLocation('/', '?judge=1&step=9')).toEqual({ screen: 'judge', repo: null, step: 4 });
    expect(parseLocation('/', '?judge=1&step=0')).toEqual({ screen: 'judge', repo: null, step: 1 });
    expect(parseLocation('/', '?judge=1&step=x')).toEqual({ screen: 'judge', repo: null, step: 1 });
  });

  it('sends everything else to the landing page', () => {
    expect(parseLocation('/twin/only-one', '')).toEqual({ screen: 'landing' });
    expect(parseLocation('/twin/%E0%A4%A/n', '')).toEqual({ screen: 'landing' });
    expect(parseLocation('/elsewhere', '?judge=2')).toEqual({ screen: 'landing' });
  });

  it('round-trips through hrefOf', () => {
    const locations: AppLocation[] = [
      { screen: 'landing' },
      { screen: 'twin', repo: 'twentyhq/twenty' },
      { screen: 'judge', repo: null, step: 3 },
      { screen: 'judge', repo: 'grafana/grafana', step: 4 },
    ];
    for (const location of locations) {
      const href = hrefOf(location);
      const [path = '/', query = ''] = href.split('?');
      expect(parseLocation(path, query === '' ? '' : `?${query}`)).toEqual(location);
    }
  });
});
