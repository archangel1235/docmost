import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import * as path from 'path';

const noWebStorage = process.allowedNodeEnvironmentFlags.has('--no-webstorage')
  ? '--no-webstorage'
  : '--no-experimental-webstorage';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@docmost/editor-ext': path.resolve(
        __dirname,
        '../../packages/editor-ext/src/index.ts',
      ),
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    // node's own localStorage hides jsdom's
    execArgv: [noWebStorage],
    globals: true,
    setupFiles: [],
  },
});
