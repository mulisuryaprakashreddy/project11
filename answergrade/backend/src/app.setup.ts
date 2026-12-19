import { ValidationPipe, type INestApplication } from '@nestjs/common';

export const DEV_SECRET = 'development-only-secret';
const PLACEHOLDER = /^replace-with/i;

/** The signing key for sign-in tokens. Development falls back to a fixed key; production must set its own. */
export function jwtSecret(env = process.env): string {
  const secret = env.JWT_ACCESS_SECRET;
  return secret && !PLACEHOLDER.test(secret) ? secret : DEV_SECRET;
}

/** Stops a production server from starting with settings that are only safe on a developer's machine. */
export function checkEnvironment(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  const problems: string[] = [];
  if (jwtSecret(env) === DEV_SECRET || jwtSecret(env).length < 32)
    problems.push('JWT_ACCESS_SECRET must be set to a random value of at least 32 characters.');
  if (!env.DATABASE_URL) problems.push('DATABASE_URL must be set.');
  if (!env.CORS_ORIGIN) problems.push('CORS_ORIGIN must be set to the address of the frontend, for example https://marks.school.example.');
  if (problems.length) throw new Error('Refusing to start in production:\n- ' + problems.join('\n- '));
}

/** Settings shared by the real server and the end-to-end tests. */
export function configureApp(app: INestApplication, env = process.env) {
  app.setGlobalPrefix('api/v1');
  // Only the frontend's own address may call the API from a browser.
  const origins = (env.CORS_ORIGIN ?? 'http://localhost:3000,http://127.0.0.1:3000').split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({ origin: origins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type'], maxAge: 600 });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
}
