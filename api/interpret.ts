import { handleAvailability, handleInterpret } from './_lib/interpret.ts';

/** `GET /api/interpret`: `{ ai: boolean }`. */
export function GET(): Response {
  return handleAvailability(process.env);
}

/** `POST /api/interpret`: turns a what-if sentence into validated overrides. */
export function POST(request: Request): Promise<Response> {
  return handleInterpret(request, process.env, fetch);
}
