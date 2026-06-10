#!/usr/bin/env node
/**
 * NexusAgent CLI entry point
 * Bootstraps tsx to run the TypeScript CLI
 */

import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const cliPath = resolve(__dirname, '..', 'apps', 'cli', 'src', 'index.ts');

// Use tsx to run TypeScript directly — no build step needed
const tsxPath = resolve(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');

const child = spawn(
  process.execPath,
  [tsxPath, cliPath, ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    cwd: process.cwd(),
    env: process.env,
  }
);

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error('Failed to start NexusAgent CLI:', err.message);
  console.error('Make sure dependencies are installed: npm install');
  process.exit(1);
});
