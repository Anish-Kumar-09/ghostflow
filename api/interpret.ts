import { createAiThrottle, overAiLimit } from './_lib/http.ts';
import { handleAvailability, handleInterpret } from './_lib/interpret.ts';

// Per instance.
const throttle = createAiThrottle();

/** `GET /api/interpret`: `{ ai: boolean }`. */
export function GET(): Response {
  return handleAvailability(process.env);
}

/** `POST /api/interpret`: turns a what-if sentence into validated overrides. */
export async function POST(request: Request): Promise<Response> {
  const refused = overAiLimit(request, throttle, Date.now());
  if (refused !== null) return refused;
  return handleInterpret(request, process.env, fetch);
}
