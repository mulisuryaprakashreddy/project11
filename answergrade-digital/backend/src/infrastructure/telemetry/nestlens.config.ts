import { resolve } from 'node:path';
import type { NestLensConfig } from 'nestlens';

export function nestLensConfig(env = process.env): NestLensConfig {
  const enabled = env.NODE_ENV !== 'production' && env.NESTLENS_ENABLED !== 'false';
  if (!enabled) return { enabled: false };
  const port = Number(env.NESTLENS_PORT ?? 3011);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === Number(env.PORT ?? 3010)) {
    throw new Error('NESTLENS_PORT must be a valid port different from PORT.');
  }
  return {
    enabled: true,
    path: '/nestlens',
    server: { host: '127.0.0.1', port },
    trustProxy: false,
    authorization: { allowedEnvironments: ['development'], allowedIps: ['127.0.0.1'] },
    storage: { driver: 'sqlite', sqlite: { filename: resolve(env.NESTLENS_DB_PATH ?? 'ai/nestlens.db') }, maxEntries: 5000 },
    pruning: { enabled: true, maxAge: 24, interval: 15 },
    watchers: { request: { maxBodySize: 32 * 1024, captureSession: false, captureMemory: false }, query: true, exception: true, log: true },
    security: { dataMasking: { sensitiveParams: ['password', 'passwordHash', 'accessToken', 'refreshToken', 'answer', 'answers'], maskReplacement: '[REDACTED]' } },
  };
}
