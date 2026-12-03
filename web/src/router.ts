import { parseRepoInput } from './start/parse-repo-input.ts';

/** Where the app is: the start screen, one repository's twin workspace, or the guided judge path. */
export type AppLocation =
  | { readonly screen: 'start' }
  | { readonly screen: 'twin'; readonly repo: string; readonly view: TwinView }
  | { readonly screen: 'judge'; readonly repo: string | null; readonly step: number };

/** The two tabs of the twin workspace. */
export type TwinView = 'scenario' | 'trust';

/** The guided path has five steps over the two screens (design, "Judge mode"). */
export const JUDGE_STEPS = 5;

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
 * Reads a location from a path and a query string. `/?judge=1[&repo=o/n][&step=n]` is the judge path, `/twin/o/n[?view=trust]`
 * a twin workspace (any well-formed `owner/name`, preloaded or not), and anything else the start screen.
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
    if (owner !== null && name !== null) {
      const parsed = parseRepoInput(`${owner}/${name}`);
      if (parsed.ok && parsed.repo === `${owner}/${name}`) {
        return { screen: 'twin', repo: parsed.repo, view: params.get('view') === 'trust' ? 'trust' : 'scenario' };
      }
    }
  }
  return { screen: 'start' };
}

/** The address of a location; the inverse of `parseLocation`. */
export function hrefOf(location: AppLocation): string {
  switch (location.screen) {
    case 'start':
      return '/';
    case 'twin': {
      const [owner = '', name = ''] = location.repo.split('/');
      const view = location.view === 'trust' ? '?view=trust' : '';
      return `/twin/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${view}`;
    }
    case 'judge': {
      const repo = location.repo === null ? '' : `&repo=${encodeURIComponent(location.repo).replace(/%2F/g, '/')}`;
      return `/?judge=1${repo}&step=${location.step}`;
    }
  }
}