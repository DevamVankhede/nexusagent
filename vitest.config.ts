import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@nexusagent/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@nexusagent/memory': path.resolve(__dirname, 'packages/memory/src/index.ts'),
      '@nexusagent/mastery': path.resolve(__dirname, 'packages/mastery/src/index.ts'),
      '@nexusagent/goaldna': path.resolve(__dirname, 'packages/goaldna/src/index.ts'),
      '@nexusagent/skills': path.resolve(__dirname, 'packages/skills/src/index.ts'),
      '@nexusagent/gateway': path.resolve(__dirname, 'packages/gateway/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/index.ts', '**/types.ts'],
    },
    testTimeout: 30000,
  },
});
