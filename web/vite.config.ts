import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { twinDataPlugin } from './vite/twin-data-plugin.ts';

export default defineConfig({
  plugins: [react(), twinDataPlugin()],
  build: { outDir: 'dist', emptyOutDir: true },
});
