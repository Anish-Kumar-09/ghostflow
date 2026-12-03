import { describe, expect, it } from 'vitest';
import { hrefOf, parseLocation, type AppLocation } from './router.ts';

describe('parseLocation (criteria 2.3, 7.1)', () => {
  it('reads the landing page, a twin view and the judge path', () => {
    expect(parseLocation('/', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/twin/o/n', '')).toEqual({ screen: 'twin', repo: 'o/n', view: 'scenario' });
    expect(parseLocation('/?judge=1&repo=o/n&step=2', '?judge=1&repo=o/n&step=2')).toEqual({ screen: 'judge', repo: 'o/n', step: 2 });
    expect(parseLocation('/', '?judge=1&repo=o/n&step=2')).toEqual({ screen: 'judge', repo: 'o/n', step: 2 });
  });

  it('defaults the judge step to 1 and the repository to none, and clamps a bad step', () => {
    expect(parseLocation('/', '?judge=1')).toEqual({ screen: 'judge', repo: null, step: 1 });
    expect(parseLocation('/', '?judge=1&step=9')).toEqual({ screen: 'judge', repo: null, step: 5 });
    expect(parseLocation('/', '?judge=1&step=5')).toEqual({ screen: 'judge', repo: null, step: 5 });
    expect(parseLocation('/', '?judge=1&step=0')).toEqual({ screen: 'judge', repo: null, step: 1 });
    expect(parseLocation('/', '?judge=1&step=x')).toEqual({ screen: 'judge', repo: null, step: 1 });
  });

  it('sends everything else to the landing page', () => {
    expect(parseLocation('/twin/only-one', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/twin/%E0%A4%A/n', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/elsewhere', '?judge=2')).toEqual({ screen: 'start' });
  });

  it('round-trips through hrefOf', () => {
    const locations: AppLocation[] = [
      { screen: 'start' },
      { screen: 'twin', repo: 'twentyhq/twenty', view: 'scenario' },
      { screen: 'twin', repo: 'o/n', view: 'trust' },
      { screen: 'judge', repo: null, step: 3 },
      { screen: 'judge', repo: 'grafana/grafana', step: 4 },
      { screen: 'judge', repo: 'grafana/grafana', step: 5 },
    ];
    for (const location of locations) {
      const href = hrefOf(location);
      const [path = '/', query = ''] = href.split('?');
      expect(parseLocation(path, query === '' ? '' : `?${query}`)).toEqual(location);
    }
  });
});

describe('twin addresses (resurrection-ui 1.2)', () => {
  it('reads ?view=trust and defaults to the scenario tab', () => {
    expect(parseLocation('/twin/o/n', '?view=trust')).toEqual({ screen: 'twin', repo: 'o/n', view: 'trust' });
    expect(parseLocation('/twin/o/n', '?view=other')).toEqual({ screen: 'twin', repo: 'o/n', view: 'scenario' });
  });

  it('treats a well-formed owner/name that is not preloaded as a twin location', () => {
    expect(parseLocation('/twin/some-org/some.repo', '')).toEqual({ screen: 'twin', repo: 'some-org/some.repo', view: 'scenario' });
  });

  it('does not treat a malformed name as a twin location', () => {
    expect(parseLocation('/twin/o/..', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/twin/o/a%20b', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/twin/a%2Fb/c', '')).toEqual({ screen: 'start' });
    expect(parseLocation('/twin/o/n.git', '')).toEqual({ screen: 'start' });
  });

  it('writes the trust view into the address', () => {
    expect(hrefOf({ screen: 'twin', repo: 'o/n', view: 'trust' })).toBe('/twin/o/n?view=trust');
    expect(hrefOf({ screen: 'twin', repo: 'o/n', view: 'scenario' })).toBe('/twin/o/n');
  });
});