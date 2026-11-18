import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Component tests opt into jsdom with a `// @vitest-environment jsdom` line. The default is Node, because jsdom
// replaces the global URL and the ingest and engine modules need Node's file URLs.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'vite/**/*.test.ts'],
  },
});
