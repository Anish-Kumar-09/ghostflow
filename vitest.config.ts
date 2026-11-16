import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['engine', 'ingest', 'mcp', 'web', 'api', 'scripts'],
  },
});
