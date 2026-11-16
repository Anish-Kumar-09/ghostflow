---
inclusion: always
---
# Tech

- Language: TypeScript (strict) everywhere. Node 22. npm workspaces.
- Tests: Vitest. Property-based tests with fast-check for the engine and calibration.
- Frontend: Vite + React. Charts drawn with plain SVG or a small library; no heavy UI kit.
- Serverless: functions under `api/` (Vercel style). Only two server responsibilities: GitHub proxy with cache, and LLM calls.
- LLM: OpenAI-compatible HTTP endpoint configured by env (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`). Every AI feature must have a no-AI fallback.
- GitHub: REST/GraphQL with a server-side token from env (`GITHUB_TOKEN`). Never call GitHub from the browser. Cache responses on disk/in KV.
- Determinism: the engine is pure. Same model + same inputs + same seed = byte-identical output. No `Date.now()` or `Math.random()` inside the engine; randomness comes from a seeded PRNG passed in.
- Windows dev machine: write files with `\n` line endings; sort paths with an explicit comparator.
- No secrets in the repo. `.env.example` lists every variable.
