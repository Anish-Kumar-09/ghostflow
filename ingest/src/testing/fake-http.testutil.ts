import type { HttpFn, HttpRequest, HttpResponse } from '../github/graphql.ts';

/** Records every request and answers from a fixed script, in order. Fails the test if the script runs out. */
export function scriptedHttp(responses: readonly HttpResponse[]): { http: HttpFn; requests: HttpRequest[] } {
  const requests: HttpRequest[] = [];
  let next = 0;
  const http: HttpFn = async (request) => {
    requests.push(request);
    const response = responses[next];
    next += 1;
    if (response === undefined) throw new Error(`Unexpected request #${next}`);
    return response;
  };
  return { http, requests };
}

/** Answers each page request with the page keyed by its `after` cursor (`null` for the first page). */
export function pagedHttp(pages: Readonly<Record<string, unknown>>): { http: HttpFn; requests: HttpRequest[] } {
  const requests: HttpRequest[] = [];
  const http: HttpFn = async (request) => {
    requests.push(request);
    const variables = (JSON.parse(request.body) as { variables: { after: string | null } }).variables;
    const key = variables.after ?? 'first';
    const json = pages[key];
    if (json === undefined) throw new Error(`No recorded page for cursor ${key}`);
    return { status: 200, retryAfter: null, json };
  };
  return { http, requests };
}

export function ok(json: unknown): HttpResponse {
  return { status: 200, retryAfter: null, json };
}

export function limited(retryAfter: string | null): HttpResponse {
  return { status: 429, retryAfter, json: null };
}

export function serverError(status: number): HttpResponse {
  return { status, retryAfter: null, json: null };
}

/**
 * Serves one list of PR nodes as cursor pages of whatever size the request asks for (`variables.first`).
 * The cursor is `c<offset>`. A request for more than `maxSize` PRs answers 502.
 */
export function slicedHttp(
  nodes: readonly unknown[],
  maxSize = Number.POSITIVE_INFINITY,
): { http: HttpFn; requests: { first: number; after: string | null }[] } {
  const requests: { first: number; after: string | null }[] = [];
  const http: HttpFn = async (request) => {
    const variables = (JSON.parse(request.body) as { variables: { first: number; after: string | null } }).variables;
    requests.push({ first: variables.first, after: variables.after });
    if (variables.first > maxSize) return serverError(502);
    const offset = variables.after === null ? 0 : Number(variables.after.slice(1));
    const end = Math.min(offset + variables.first, nodes.length);
    const json = {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: end < nodes.length, endCursor: `c${end}` },
            nodes: nodes.slice(offset, end),
          },
        },
      },
    };
    return { status: 200, retryAfter: null, json };
  };
  return { http, requests };
}
