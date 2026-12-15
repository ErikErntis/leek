import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@leek/db/schema';
import { createAuth } from '@leek/auth/server';
import { createApp } from './app';
import { createBrevoPasswordResetSender } from './brevo-password-reset';
import { demoData } from '@leek/contracts/demo';

test('real auth: migrations, signup, cookies, credentials, revocation, origins and limits', async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile(new URL('../../../packages/db/migrations/0000_stormy_paibok.sql', import.meta.url), 'utf8'));
    const existingId = '10000000-0000-4000-8000-000000000099';
    await client.query('INSERT INTO users (id,name,email) VALUES ($1,$2,$3)', [existingId, 'Olemasolev', 'existing@example.ee']);
    await client.exec(await readFile(new URL('../../../packages/db/migrations/0001_flaky_nebula.sql', import.meta.url), 'utf8'));
    const existing = await client.query<{ id: string; email_verified: boolean }>('SELECT id,email_verified FROM users WHERE id=$1', [existingId]);
    assert.equal(existing.rows[0]!.id, existingId);
    assert.equal(existing.rows[0]!.email_verified, false);
    const db = drizzle(client, { schema });
    const auth = createAuth(db as unknown as Parameters<typeof createAuth>[0], {
      publicURL: 'https://leek.test', secret: 'test-only-secret-with-at-least-32-characters-DO-NOT-DEPLOY',
    });
    const app = createApp({ readPublic: async () => structuredClone(demoData), check: async () => {} }, [], auth);
    async function request(path: string, body?: object, cookie?: string, origin = 'https://leek.test', ip = '198.51.100.1') {
      return app.request(`https://leek.test/api/auth/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': ip, 'X-Leek-Auth-IP': ip, ...(cookie ? { Cookie: cookie } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    }
    const credentials = { name: '  Mari Maasikas  ', email: 'mari@example.ee', password: 'Correct-test-password-42', role: 'admin' };
    const denied = await request('sign-up/email', credentials, undefined, 'https://evil.test');
    assert.equal(denied.status, 403);
    const signup = await request('sign-up/email', credentials);
    assert.equal(signup.status, 200, await signup.clone().text());
    const cookies = signup.headers.getSetCookie();
    const sessionCookie = cookies.find(value => value.startsWith('__Secure-leek.session_token='));
    assert.ok(sessionCookie);
    assert.match(sessionCookie, /HttpOnly/i);
    assert.match(sessionCookie, /Secure/i);
    assert.match(sessionCookie, /SameSite=Lax/i);
    assert.doesNotMatch(sessionCookie, /Domain=/i);
    const cookie = sessionCookie.split(';')[0]!;
    const account = await client.query<{ password: string; role: string; name: string }>('SELECT a.password,u.role,u.name FROM auth_accounts a JOIN users u ON u.id=a.user_id WHERE u.email=$1', [credentials.email]);
    assert.notEqual(account.rows[0]!.password, credentials.password);
    assert.ok(account.rows[0]!.password.length > 40);
    assert.equal(account.rows[0]!.role, 'member');
    assert.equal(account.rows[0]!.name, 'Mari Maasikas');
    const session = await (await request('get-session?disableRefresh=true', undefined, cookie)).json();
    assert.equal(session.user.email, credentials.email);
    assert.equal(await (await request('get-session', undefined, '__Secure-leek.session_token=forged')).json(), null);
    assert.equal(await (await request('get-session')).json(), null);
    assert.equal((await request('sign-in/email', { email: credentials.email, password: 'wrong-password' })).status, 401);
    const duplicate = await request('sign-up/email', credentials);
    assert.ok(duplicate.status >= 400);
    assert.equal((await client.query('SELECT * FROM users WHERE email=$1', [credentials.email])).rows.length, 1);
    const login = await request('sign-in/email', credentials);
    assert.equal(login.status, 200);
    const loginCookie = login.headers.getSetCookie().find(value => value.startsWith('__Secure-leek.session_token='))!.split(';')[0]!;
    assert.equal((await request('sign-out', {}, loginCookie)).status, 200);
    assert.equal(await (await request('get-session', undefined, loginCookie)).json(), null);
    // Expired sessions cannot authorize a page either.
    await client.exec("UPDATE auth_sessions SET expires_at = now() - interval '1 day'");
    assert.equal(await (await request('get-session', undefined, cookie)).json(), null);
    // Changing attacker-controlled forwarded headers cannot reset the shared bucket.
    let limited = false;
    for (let index = 0; index < 12; index++) {
      const response = await request('sign-up/email', { name: 'x', email: `limit${index}@example.ee`, password: 'test-password-42' }, undefined, 'https://leek.test', `198.51.100.${index + 10}`);
      if (response.status === 429) { limited = true; break; }
    }
    assert.equal(limited, true);
  } finally { await client.close(); }
});

test('browser password reset is opt-in, scoped to one test user and consumes the token once', async () => {
  const client = new PGlite();
  try {
    for (const migration of ['0000_stormy_paibok.sql', '0001_flaky_nebula.sql']) {
      await client.exec(await readFile(new URL(`../../../packages/db/migrations/${migration}`, import.meta.url), 'utf8'));
    }
    const db = drizzle(client, { schema }) as unknown as Parameters<typeof createAuth>[0];
    const config = { publicURL: 'https://leek.test', secret: 'test-only-secret-with-at-least-32-characters-DO-NOT-DEPLOY' };
    const repository = { readPublic: async () => structuredClone(demoData), check: async () => {} };
    const defaults = createApp(repository, [], createAuth(db, config));
    const key = 'ef'.repeat(32);
    function post(app: typeof defaults, path: string, body: object, resetKey = key, origin = config.publicURL) {
      return app.request(`${config.publicURL}/api/auth/${path}`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Leek-Reset-Test-Key': resetKey },
        body: JSON.stringify(body),
      });
    }

    const credentials = { name: 'Testkasutaja', email: 'reset@example.ee', password: 'initial-password' };
    const requestBody = { email: credentials.email };
    assert.equal((await post(defaults, 'request-password-reset', requestBody)).status, 404);
    assert.equal((await post(defaults, 'reset-password', { token: 'token', newPassword: 'updated-password' })).status, 404);
    const signup = await post(defaults, 'sign-up/email', credentials);
    assert.equal(signup.status, 200, await signup.clone().text());
    const userId = (await signup.json()).user.id;
    const oldSession = signup.headers.getSetCookie().find(value => value.startsWith('__Secure-leek.session_token='))!.split(';')[0]!;
    const app = createApp(repository, [], createAuth(db, { ...config, passwordResetTest: { userId, key } }));
    assert.equal((await post(app, 'request-password-reset', requestBody, '')).status, 403);
    assert.equal((await post(app, 'request-password-reset', requestBody, key, 'https://other.test')).status, 403);
    assert.equal((await post(app, 'request-password-reset', { email: 'other@example.ee' })).status, 403);

    const issued = await post(app, 'request-password-reset', requestBody);
    assert.equal(issued.status, 200, await issued.clone().text());
    assert.equal(issued.headers.get('cache-control'), 'no-store');
    const expired = (await issued.json()).token;
    assert.equal(typeof expired, 'string');
    await client.exec("UPDATE auth_verifications SET expires_at = now() - interval '1 minute'");
    const newPassword = 'updated-password';
    assert.equal((await post(app, 'reset-password', { token: expired, newPassword }, '')).status, 400);

    const next = await post(app, 'request-password-reset', requestBody);
    assert.equal(next.status, 200, await next.clone().text());
    const { token } = await next.json();
    const reset = await post(app, 'reset-password', { token, newPassword }, '');
    assert.equal(reset.status, 200, await reset.clone().text());
    assert.equal((await post(app, 'reset-password', { token, newPassword }, '')).status, 400);
    const session = await app.request(`${config.publicURL}/api/auth/get-session`, { headers: { Cookie: oldSession } });
    assert.equal(await session.json(), null);
    assert.equal((await post(app, 'sign-in/email', credentials)).status, 401);
    assert.equal((await post(app, 'sign-in/email', { ...credentials, password: newPassword })).status, 200);
    await client.query("UPDATE users SET role = 'admin' WHERE id = $1", [userId]);
    assert.equal((await post(app, 'request-password-reset', requestBody)).status, 403);
  } finally { await client.close(); }
});

test('email password reset sends only through Brevo and never returns the token to the requester', async t => {
  const client = new PGlite();
  try {
    for (const migration of ['0000_stormy_paibok.sql', '0001_flaky_nebula.sql']) {
      await client.exec(await readFile(new URL(`../../../packages/db/migrations/${migration}`, import.meta.url), 'utf8'));
    }
    const origin = 'https://loode24.ee';
    const db = drizzle(client, { schema }) as unknown as Parameters<typeof createAuth>[0];
    const brevo = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(new Headers(init.headers).get('api-key'), 'mock-brevo-key');
      return new Response(null, { status: 201 });
    });
    const auth = createAuth(db, {
      publicURL: origin,
      secret: 'test-only-secret-with-at-least-32-characters-DO-NOT-DEPLOY',
      sendPasswordResetEmail: createBrevoPasswordResetSender('mock-brevo-key'),
    });
    const app = createApp({ check: async () => {}, readPublic: async () => structuredClone(demoData) }, [], auth);
    const post = (path: string, body: object, requestOrigin = origin) => app.request(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const email = 'reset@example.ee';
    const signup = await post('sign-up/email', { name: 'Testkasutaja', email, password: 'initial-password' });
    assert.equal(signup.status, 200);
    assert.equal((await post('request-password-reset', { email }, 'https://other.test')).status, 403);
    const unknown = await post('request-password-reset', { email: 'missing@example.ee' });
    assert.equal(unknown.status, 200);
    assert.equal(brevo.mock.callCount(), 0);

    assert.equal((await post('request-password-reset', { email, redirectTo: 'https://other.test' })).status, 403);
    const requested = await post('request-password-reset', { email });
    assert.equal(requested.status, 200);
    assert.equal(requested.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await requested.json(), await unknown.json());
    assert.equal(brevo.mock.callCount(), 1);
    const mail = JSON.parse(String(brevo.mock.calls[0]!.arguments[1]?.body));
    assert.equal(mail.sender.email, 'no-reply@loode24.ee');
    assert.equal(mail.to[0].email, email);
    const link = new URL(mail.textContent.split('\n').find((line: string) => line.startsWith('https://')));
    assert.equal(link.origin, origin);
    assert.equal(link.pathname, '/taasta-parool');
    assert.equal(link.search, '');
    const token = new URLSearchParams(link.hash.slice(1)).get('token');
    assert.ok(token);
    const reset = { token, newPassword: 'updated-password' };
    assert.equal((await post('reset-password', reset)).status, 200);
    assert.equal((await post('reset-password', reset)).status, 400);
    assert.equal((await post('sign-in/email', { email, password: reset.newPassword })).status, 200);
  } finally { await client.close(); }
});
