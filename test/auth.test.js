import './setup.js';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Auth, AuthError } from '../src/auth/index.js';
import { computed } from '../src/signal.js';
import { ComponentContext, pushContext, popContext } from '../src/lifecycle.js';

const nativeFetch = globalThis.fetch;
const profile = { authenticated: true, user: { id: '1', username: 'lem', roles: ['ADMIN'], password: 'secret', sessionId: 'secret' } };
const json = (data = profile, status = 200) => Response.json(data, { status });
let calls;
function mock(handler = () => json()) {
    globalThis.fetch = async request => { calls.push(request); return handler(request); };
}
function configure(options = {}) { Auth.configure({ sync: false, csrfUrl: null, ...options }); }
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => { calls = []; mock(); configure(); });
afterEach(() => { Auth.dispose(); globalThis.fetch = nativeFetch; delete window.BroadcastChannel; Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });

test('configuration and imports do not request sessions; both exports are identical', async () => {
    assert.equal(Auth.status(), 'uninitialized');
    assert.equal(Auth.isAuthenticated(), false);
    assert.equal(calls.length, 0);
    assert.equal((await import('@lemadane/primaljs')).Auth, Auth);
    assert.equal((await import('@lemadane/primaljs/auth')).Auth, Auth);
});
test('login verifies an immutable public profile and reactive role helpers', async () => {
    const authenticated = computed(() => Auth.isAuthenticated());
    assert.equal(authenticated.value, false);
    await Auth.login({ username: 'lem', password: 'secret' });
    assert.equal(authenticated.value, true);
    assert.equal(Auth.user().password, undefined);
    assert.equal(Auth.user().sessionId, undefined);
    assert.equal(Auth.hasRole('ADMIN'), true);
    assert.equal(Auth.hasAnyRole(['USER', 'ADMIN']), true);
    assert.equal(Auth.hasAllRoles(['USER', 'ADMIN']), false);
    assert.throws(() => Auth.user().roles.push('ROOT'));
    assert.equal(calls[0].credentials, 'same-origin');
    assert.equal(calls[0].cache, 'no-store');
    assert.equal(calls[0].redirect, 'error');
    assert.deepEqual(await calls[0].json(), { username: 'lem', password: 'secret' });
    authenticated.dispose();
});
test('invalid credentials clear user without exposing server response', async () => {
    mock(() => json({ password: 'secret' }, 401));
    await assert.rejects(Auth.login({}), error => error.code === 'unauthenticated' && !error.message.includes('secret'));
    assert.equal(Auth.status(), 'unauthenticated');
    assert.equal(Auth.user(), null);
});
test('logout handles 204 and invalidates CSRF', async () => {
    await Auth.restore();
    mock(() => new Response(null, { status: 204 }));
    await Auth.logout();
    assert.equal(Auth.status(), 'unauthenticated');
    assert.equal(Auth.user(), null);
});
test('failed logout reports error rather than successful invalidation', async () => {
    await Auth.restore();
    mock(() => { throw new TypeError('network'); });
    await assert.rejects(Auth.logout());
    assert.equal(Auth.status(), 'error');
    assert.equal(Auth.isAuthenticated(), false);
});
test('restoration deduplicates concurrent requests', async () => {
    const response = deferred(); mock(() => response.promise);
    const a = Auth.restore(); const b = Auth.restore();
    assert.equal(a, b);
    assert.equal(Auth.status(), 'checking');
    assert.equal(calls.length, 1);
    response.resolve(json()); await a;
    assert.equal(Auth.isAuthenticated(), true);
});
test('restore 401 expires; malformed and 500 responses fail closed', async () => {
    for (const response of [json({}, 401), json({}, 500), new Response('bad json')]) {
        mock(() => response);
        await Auth.restore().catch(() => {});
        assert.equal(Auth.isAuthenticated(), false);
        assert.equal(Auth.user(), null);
    }
});
test('fetch preserves native responses and 403 preserves a valid session', async () => {
    await Auth.restore();
    const forbidden = json({}, 403); mock(() => forbidden);
    assert.equal(await Auth.fetch('/api/orders'), forbidden);
    assert.equal(Auth.isAuthenticated(), true);
    const unauthorized = json({}, 401); mock(() => unauthorized);
    assert.equal(await Auth.fetch('/api/orders'), unauthorized);
    assert.equal(Auth.status(), 'unauthenticated');
});
test('concurrent 401 requests emit expiration once', async () => {
    await Auth.restore(); let expired = 0;
    Auth.subscribe(state => { if (state.status === 'unauthenticated') expired++; });
    mock(() => json({}, 401));
    await Promise.all([Auth.fetch('/a'), Auth.fetch('/b')]);
    assert.equal(expired, 1);
});
test('CSRF retrieval is deduplicated and applied to all unsafe methods', async () => {
    configure({ csrfUrl: '/csrf', csrfHeader: 'X-Test' });
    mock(request => request.url.endsWith('/csrf') ? json({ csrfToken: 'token' }) : json());
    await Promise.all(['POST', 'PUT', 'PATCH', 'DELETE'].map(method => Auth.fetch('/orders', { method })));
    assert.equal(calls.filter(request => request.url.endsWith('/csrf')).length, 1);
    for (const request of calls.filter(request => request.url.endsWith('/orders'))) assert.equal(request.headers.get('X-Test'), 'token');
});
test('CSRF applies to login/logout and rotates after login', async () => {
    configure({ csrfUrl: '/csrf', extractCsrf: async response => (await response.json()).token });
    let count = 0;
    mock(request => request.url.endsWith('/csrf') ? json({ token: `t${++count}` }) : request.url.endsWith('/logout') ? new Response(null, { status: 204 }) : json());
    await Auth.login({}); await Auth.logout();
    assert.equal(count, 2);
    assert.equal(calls[1].headers.get('X-CSRF-Token'), 't1');
    assert.equal(calls[3].headers.get('X-CSRF-Token'), 't2');
});
test('failed CSRF prevents writes without retry', async () => {
    configure({ csrfUrl: '/csrf' }); mock(() => json({}, 403));
    await assert.rejects(Auth.fetch('/orders', { method: 'POST' }), AuthError);
    assert.equal(calls.length, 1);
});
test('rejects arbitrary origins and URL credentials before any request', async () => {
    for (const url of ['https://evil.test/orders', '//evil.test/orders', 'http://user:pass@localhost/orders', 'data:text/plain,hello']) {
        await assert.rejects(Auth.fetch(url, { method: 'POST', body: 'secret' }), /untrusted-origin/);
    }
    assert.equal(calls.length, 0);
    assert.throws(() => configure({ loginUrl: 'https://evil.test/login' }), /untrusted-origin/);
});
test('explicit trusted cross-origin backend and Request options work', async () => {
    configure({ trustedOrigins: ['https://api.example.test'], credentials: 'include' });
    await Auth.fetch(new Request('https://api.example.test/orders', { method: 'POST', body: 'body', headers: { 'X-Custom': 'yes' } }));
    assert.equal(calls[0].credentials, 'include');
    assert.equal(calls[0].headers.get('X-Custom'), 'yes');
    assert.equal(await calls[0].text(), 'body');
});
test('AbortSignal cancels native request without changing auth state', async () => {
    await Auth.restore();
    mock(request => new Promise((resolve, reject) => {
        if (request.signal.aborted) reject(request.signal.reason);
        else request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
    }));
    const controller = new AbortController();
    const pending = Auth.fetch('/orders', { signal: controller.signal }); controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(Auth.isAuthenticated(), true);
});
test('subscriptions are removable and bound to component destruction', async () => {
    const ctx = new ComponentContext('auth'); let updates = 0;
    pushContext(ctx); const unsubscribe = Auth.subscribe(() => updates++); popContext();
    await Auth.restore(); assert.equal(updates, 3);
    ctx.dispose(); await Auth.restore(); assert.equal(updates, 3);
    unsubscribe();
});
test('stale restoration and stale 401 cannot undo a newer login/logout', async () => {
    const old = deferred(); mock(() => old.promise);
    const restoration = Auth.restore();
    mock(() => new Response(null, { status: 204 })); await Auth.logout();
    old.resolve(json()); await assert.rejects(restoration, { name: 'AbortError' });
    assert.equal(Auth.status(), 'unauthenticated');
    const stale = deferred(); mock(() => stale.promise); const request = Auth.fetch('/orders');
    mock(() => json()); await Auth.login({});
    stale.resolve(json({}, 401)); await request;
    assert.equal(Auth.isAuthenticated(), true);
});
test('concurrent login/logout mutations are rejected, never retried', async () => {
    const pending = deferred(); mock(() => pending.promise);
    const login = Auth.login({});
    await assert.rejects(Auth.logout(), /operation-in-progress/);
    pending.resolve(json()); await login;
    assert.equal(calls.length, 1);
});
test('offline is not expiration and online revalidates', async () => {
    await Auth.restore();
    window.dispatchEvent(new Event('offline'));
    assert.equal(Auth.status(), 'offline'); assert.equal(Auth.isAuthenticated(), false);
    window.dispatchEvent(new Event('online')); await tick();
    assert.equal(Auth.isAuthenticated(), true);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    mock(() => { throw new TypeError('offline'); });
    await assert.rejects(Auth.restore()); assert.equal(Auth.status(), 'offline');
});
test('cross-tab signals carry no profile and always revalidate without rebroadcast loops', async () => {
    const instances = [];
    window.BroadcastChannel = class {
        messages = []; closed = false;
        constructor() { instances.push(this); }
        postMessage(message) { this.messages.push(message); }
        close() { this.closed = true; }
    };
    configure({ sync: true }); const channel = instances[0];
    await Auth.login({ password: 'secret' });
    assert.deepEqual(channel.messages, [{ type: 'login' }]);
    mock(() => json({}, 401)); channel.onmessage({ data: { type: 'logout' } }); await tick();
    assert.equal(Auth.status(), 'unauthenticated');
    assert.equal(channel.messages.length, 1);
    Auth.dispose(); assert.equal(channel.closed, true); assert.equal(channel.onmessage, null);
});
test('dispose aborts requests, stops events, clears subscriptions and stale results', async () => {
    let aborted = false; let updates = 0; Auth.subscribe(() => updates++);
    const pending = deferred(); mock(request => { request.signal.addEventListener('abort', () => { aborted = true; }); return pending.promise; });
    const restoration = Auth.restore(); Auth.dispose();
    const count = updates; window.dispatchEvent(new Event('online'));
    pending.resolve(json()); await assert.rejects(restoration, { name: 'AbortError' });
    assert.equal(aborted, true); assert.equal(updates, count); assert.equal(calls.length, 1);
    assert.equal(Auth.status(), 'uninitialized');
});
test('unsafe return paths and redirect configuration are rejected', async () => {
    for (const path of ['https://evil.test', '//evil.test', '/\\evil.test', '/%2f%2fevil.test', '/%0aevil']) {
        assert.throws(() => configure({ loginPage: path }), /unsafe-redirect/);
        assert.equal(Auth.takeReturnTo(path), '/');
    }
});

test('caller abort with a custom reason does not change authentication', async () => {
    await Auth.restore();
    const controller = new AbortController(); controller.abort('user cancelled');
    await assert.rejects(Auth.fetch('/orders', { method: 'POST', signal: controller.signal }), reason => reason === 'user cancelled');
    assert.equal(Auth.isAuthenticated(), true);
});
test('logout 403 preserves the previous verified session', async () => {
    await Auth.restore(); mock(() => json({}, 403));
    await assert.rejects(Auth.logout(), error => error.status === 403);
    assert.equal(Auth.isAuthenticated(), true);
});
test('disposal aborts an internal response body still being read', async () => {
    const parsing = deferred(); let aborted = false;
    configure({ mapSession: () => parsing.promise });
    mock(request => { request.signal.addEventListener('abort', () => { aborted = true; }); return json(); });
    const pending = Auth.restore(); await tick();
    Auth.dispose(); assert.equal(aborted, true);
    parsing.resolve(profile); await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(Auth.status(), 'uninitialized');
});
test('fresh module import has no browser side effects', async () => {
    let listeners = 0; let channels = 0;
    const add = window.addEventListener;
    window.addEventListener = (...args) => { listeners++; return add.apply(window, args); };
    window.BroadcastChannel = class { constructor() { channels++; } };
    try {
        const { Auth: untouched } = await import('../src/auth/index.js?unused');
        assert.equal(untouched.status(), 'uninitialized');
        assert.equal(untouched.user(), null);
        assert.equal(listeners, 0); assert.equal(channels, 0); assert.equal(calls.length, 0);
    } finally { window.addEventListener = add; }
});

test('restore 403 retains a previously verified session', async () => {
    await Auth.restore(); mock(() => json({}, 403));
    await assert.rejects(Auth.restore(), error => error.status === 403);
    assert.equal(Auth.isAuthenticated(), true);
});
test('restore requested during login verifies after the mutation settles', async () => {
    const pending = deferred(); mock(() => pending.promise);
    const login = Auth.login({}); const restore = Auth.restore();
    await tick(); assert.equal(calls.length, 1);
    mock(() => json()); pending.resolve(json());
    await Promise.all([login, restore]);
    assert.equal(calls.length, 2); assert.equal(Auth.isAuthenticated(), true);
});
test('old CSRF response cannot send a write after disposal', async () => {
    configure({ csrfUrl: '/csrf' }); const pending = deferred(); mock(() => pending.promise);
    const request = Auth.fetch('/orders', { method: 'POST' }); Auth.dispose();
    pending.resolve(json({ csrfToken: 'stale' }));
    await assert.rejects(request, { name: 'AbortError' }); assert.equal(calls.length, 1);
});

test('caller cancellation still reaches the fetch signal after response headers arrive', async () => {
    const controller = new AbortController();
    await Auth.fetch('/stream', { signal: controller.signal });
    assert.equal(calls[0].signal.aborted, false);
    controller.abort(); assert.equal(calls[0].signal.aborted, true);
});
