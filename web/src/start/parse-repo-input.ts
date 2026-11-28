export type RepoInput = { readonly ok: true; readonly repo: string } | { readonly ok: false; readonly reason: string };

/** The characters of an owner or a name: the same pattern `repoFileStem` accepts. */
const PART = /^[A-Za-z0-9_.-]+$/;
const URL_FORM = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.*)$/i;

function refuse(reason: string): RepoInput {
  return { ok: false, reason };
}

/**
 * Reads what a person types or pastes: `owner/name`, `https://github.com/owner/name`, `github.com/owner/name`, each with
 * an optional `.git`, trailing `/`, `/tree/...`, `?query` or `#hash` (the last three only in the URL forms). Returns
 * `owner/name` with the letter case the person used. Nothing here makes a request.
 */
export function parseRepoInput(text: string): RepoInput {
  const trimmed = text.trim();
  if (trimmed === '') return refuse('Type a repository as org/repo, or paste its GitHub address.');
  const url = URL_FORM.exec(trimmed);
  const rest = (url === null ? trimmed : (url[1] ?? '').split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  const parts = rest.split('/');
  if (parts.length < 2 || (url === null && parts.length !== 2)) {
    return refuse('That is not a repository name. Use org/repo.');
  }
  const owner = parts[0] ?? '';
  const name = (parts[1] ?? '').replace(/\.git$/i, '');
  for (const part of [owner, name]) {
    if (part === '' || part === '.' || part === '..' || !PART.test(part)) {
      return refuse('That is not a repository name. Use org/repo, with letters, digits, dots, dashes and underscores.');
    }
  }
  return { ok: true, repo: `${owner}/${name}` };
}