import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';

// Compile with TypeScript (including Nest decorator metadata), then import the
// application in THIS process. No shell or detached API child survives restart.
const require = createRequire(import.meta.url);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
if (existsSync('.env')) process.loadEnvFile('.env');
const port = Number(process.env.PORT ?? 3010);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const probe = createServer();
try {
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, resolve);
  });
  await new Promise((resolve) => probe.close(resolve));
} catch (error) {
  console.error(error.code === 'EADDRINUSE'
    ? `Backend port ${port} is already occupied. Stop the existing backend terminal before starting another watcher. No process was killed.`
    : `Cannot bind backend port ${port}: ${error.message}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.build.json', '--incremental', 'false'], { stdio: 'inherit', shell: false });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`[dev] Starting backend on port ${port}; PID ${process.pid}`);
await import('../dist/main.js');
