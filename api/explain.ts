import { createAiThrottle, overAiLimit } from './_lib/http.ts';
import { handleExplain } from './_lib/explain.ts';

// Per instance.
const throttle = createAiThrottle();

/** `POST /api/explain`: a checked explanation of a scenario from its facts, or the template with the reason. */
export async function POST(request: Request): Promise<Response> {
  const refused = overAiLimit(request, throttle, Date.now());
  if (refused !== null) return refused;
  return handleExplain(request, process.env, fetch);
}
