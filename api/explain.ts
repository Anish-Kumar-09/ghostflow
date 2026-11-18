import { handleExplain } from './_lib/explain.ts';

/** `POST /api/explain`: a checked explanation of a scenario from its facts, or the template with the reason. */
export function POST(request: Request): Promise<Response> {
  return handleExplain(request, process.env, fetch);
}
