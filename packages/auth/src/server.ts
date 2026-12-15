import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware, APIError } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { users, authSessions, authAccounts, authVerifications, authRateLimits, type createDatabase } from '@leek/db';

type AuthConfig = {
  secret: string;
  publicURL: string;
  adminURL?: string;
  portalURL?: string;
  sendPasswordResetEmail?: (email: string, resetURL: URL) => Promise<void>;
  passwordResetTest?: { userId: string; key: string };
};

export function createAuth(db: ReturnType<typeof createDatabase>['db'], config: AuthConfig) {
  if (config.secret.length < 32) throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters');
  const url = new URL(config.publicURL);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('BETTER_AUTH_URL must be the web origin without a path');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Auth requires HTTPS outside local development');

  const trustedOrigins = [url.origin];
  for (const allowedURL of [config.adminURL].filter((value): value is string => Boolean(value))) {
    const admin = new URL(allowedURL);
    if (admin.pathname !== '/' || admin.search || admin.hash || admin.username || admin.password || (admin.protocol !== 'https:' && !(admin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(admin.hostname)))) throw new Error('ADMIN_URL/PORTAL_URL must be a valid HTTPS origin (HTTP allowed locally)');
    trustedOrigins.push(admin.origin);
  }
  const sendResetEmail = config.sendPasswordResetEmail;
  const resetTest = sendResetEmail ? undefined : config.passwordResetTest;
  const resetEnabled = Boolean(sendResetEmail || resetTest);
  if (resetTest && (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(resetTest.userId) || !/^[0-9a-f]{64}$/.test(resetTest.key))) {
    throw new Error('Password reset testing requires a test user UUID and a key generated with openssl rand -hex 32');
  }
  const resetKeyHash = resetTest && createHash('sha256').update(resetTest.key).digest();
  // Deliver the token only to the request that passed the browser test checks.
  const resetDelivery = new AsyncLocalStorage<{ token?: string }>();
  const auth = betterAuth({
    appName: 'Loode24',
    secret: config.secret,
    baseURL: url.origin,
    basePath: '/api/auth',
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: users, session: authSessions, account: authAccounts, verification: authVerifications, rateLimit: authRateLimits },
      ...(resetEnabled && { transaction: true }),
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      ...(resetEnabled && {
        resetPasswordTokenExpiresIn: 15 * 60,
        revokeSessionsOnPasswordReset: true,
        async sendResetPassword({ user, token }) {
          if (sendResetEmail) {
            const resetURL = new URL('/taasta-parool', url);
            // Keep the token out of HTTP requests, access logs and referrer headers.
            resetURL.hash = new URLSearchParams({ token }).toString();
            void sendResetEmail(user.email, resetURL).catch(() => {
              console.error('Password reset email delivery failed');
            });
            return;
          }
          const delivery = resetDelivery.getStore();
          if (delivery && user.id === resetTest?.userId) delivery.token = token;
        },
      }),
    },
    session: { expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'leek',
      useSecureCookies: url.protocol === 'https:',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      // The Hono boundary replaces this header; never trust a browser-supplied value.
      ipAddress: { ipAddressHeaders: ['x-leek-auth-ip'] },
    },
    rateLimit: {
      enabled: true, storage: 'database', window: 60, max: 120,
      customRules: {
        '/sign-up/email': { window: 60, max: 10 },
        '/sign-in/email': { window: 60, max: 20 },
        '/request-password-reset': { window: 60, max: 10 },
        '/reset-password': { window: 60, max: 20 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async context => {
        if (context.path === '/request-password-reset' && resetTest) {
          const key = context.request?.headers.get('x-leek-reset-test-key') ?? '';
          if (!resetKeyHash || !resetDelivery.getStore() ||
            !timingSafeEqual(resetKeyHash, createHash('sha256').update(key).digest())) {
            throw new APIError('FORBIDDEN');
          }
          const account = await db.query.users.findFirst({
            columns: { email: true },
            where: (user, { and, eq }) => and(eq(user.id, resetTest.userId), eq(user.role, 'member')),
          });
          if (!account || account.email !== context.body?.email) throw new APIError('FORBIDDEN');
          // The browser receives the token in the response body and keeps it off URLs.
          delete context.body.redirectTo;
        }
        if (context.path === '/sign-up/email' || context.path === '/sign-in/email') {
          const email = typeof context.body?.email === 'string' ? context.body.email.trim() : '';
          if (!email || email.length > 254) throw new APIError('BAD_REQUEST', { message: 'Kontrolli e-posti aadressi.' });
          context.body.email = email;
        }
        if (context.path === '/sign-up/email') {
          const name = typeof context.body?.name === 'string' ? context.body.name.trim() : '';
          if (name.length < 2 || name.length > 100) throw new APIError('BAD_REQUEST', { message: 'Nimi peab olema 2–100 märki pikk.' });
          context.body.name = name;
        }
      }),
    },
  });

  return {
    ...auth,
    async handler(request: Request) {
      const path = new URL(request.url).pathname;
      if (path !== '/api/auth/request-password-reset' && path !== '/api/auth/reset-password') return auth.handler(request);
      const noStore = { 'Cache-Control': 'no-store' };
      if (!resetEnabled) return new Response(null, { status: 404, headers: noStore });
      if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403, headers: noStore });

      const delivery: { token?: string } = {};
      const response = !resetTest || path === '/api/auth/reset-password'
        ? await auth.handler(request)
        : await resetDelivery.run(delivery, () => auth.handler(request));
      response.headers.set('Cache-Control', 'no-store');
      if (!resetTest || !response.ok || path === '/api/auth/reset-password') return response;
      if (!delivery.token) return Response.json({}, { status: 403, headers: noStore });
      response.headers.delete('content-length');
      return Response.json({ token: delivery.token }, { headers: response.headers });
    },
  };
}
