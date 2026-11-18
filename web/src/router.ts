/** Where the app is: the landing page, one repository's twin view, or the guided judge path. */
export type AppLocation =
  | { readonly screen: 'landing' }
  | { readonly screen: 'twin'; readonly repo: string }
  | { readonly screen: 'judge'; readonly repo: string | null; readonly step: number };

export const JUDGE_STEPS = 4;

function decode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

function stepFrom(text: string | null): number {
  const step = Number.parseInt(text ?? '', 10);
  if (!Number.isInteger(step)) return 1;
  return Math.min(JUDGE_STEPS, Math.max(1, step));
}

/**
 * Reads a location from a path and a query string. `/?judge=1[&repo=o/n][&step=1..4]` is the judge path, `/twin/o/n`
 * a twin view, and anything else the landing page. A malformed address falls back to the landing page.
 */
export function parseLocation(pathname: string, search: string): AppLocation {
  const params = new URLSearchParams(search);
  if (params.get('judge') === '1') {
    const repo = params.get('repo');
    return { screen: 'judge', repo: repo === null || repo === '' ? null : repo, step: stepFrom(params.get('step')) };
  }
  const match = /^\/twin\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (match !== null) {
    const owner = decode(match[1] ?? '');
    const name = decode(match[2] ?? '');
    if (owner !== null && name !== null) return { screen: 'twin', repo: `${owner}/${name}` };
  }
  return { screen: 'landing' };
}

/** The address of a location; the inverse of `parseLocation`. */
export function hrefOf(location: AppLocation): string {
  switch (location.screen) {
    case 'landing':
      return '/';
    case 'twin': {
      const [owner = '', name = ''] = location.repo.split('/');
      return `/twin/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    }
    case 'judge': {
      const repo = location.repo === null ? '' : `&repo=${encodeURIComponent(location.repo).replace(/%2F/g, '/')}`;
      return `/?judge=1${repo}&step=${location.step}`;
    }
  }
}
