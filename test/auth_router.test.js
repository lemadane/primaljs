import './setup.js';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Auth } from '../src/auth/index.js';
import { createRouter, lazy } from '../src/router.js';
import { html } from '../src/html.js';
import { mount } from '../src/load.js';
const nativeFetch = globalThis.fetch;
let router, app;
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const session = roles => Response.json({ authenticated: true, user: { username: 'lem', roles } });
const Page = () => html`<p>protected</p>`;
beforeEach(() => { Auth.configure({ sync: false, csrfUrl: null, forbiddenPage: '/forbidden' }); globalThis.fetch = async () => session(['USER']); });
afterEach(() => { app?.dispose(); router?.destroy(); Auth.dispose(); globalThis.fetch = nativeFetch; app = null; router = null; });
function setup(routes) { router = createRouter({ auth: Auth, routes }); app = mount(() => router.RouterView(), document.querySelector('#app')); }
test('public routes do not initialize or fetch Auth', async () => {
    Auth.dispose(); let calls = 0; globalThis.fetch = async () => { calls++; return session([]); };
    router = createRouter({ routes: [{ path: '/', component: Page }] });
    await tick(); assert.equal(calls, 0); assert.equal(Auth.status(), 'uninitialized');
    assert.equal(router.activeLayers.value.length, 1);
});
test('protected components do not render until restoration completes', async () => {
    let resolve; let rendered = 0;
    globalThis.fetch = () => new Promise(r => { resolve = r; });
    setup([{ path: '/private', authenticated: true, component: () => { rendered++; return html`<p>private</p>`; } }]);
    router.navigate('/private'); await tick(); assert.equal(rendered, 0);
    resolve(session([])); await tick(); assert.equal(rendered, 1);
});
test('unauthorized redirect and safe return-to include query and hash', async () => {
    globalThis.fetch = async () => new Response(null, { status: 401 });
    setup([{ path: '/private', component: Page, authenticated: true }, { path: '/login', component: () => html`login`, guestOnly: true }]);
    router.navigate('/private?q=1#part'); await tick();
    assert.equal(window.location.pathname, '/login');
    assert.equal(document.querySelector('#app').textContent, 'login');
    globalThis.fetch = async () => session([]); await Auth.login({});
    router.navigate(Auth.takeReturnTo()); await tick();
    assert.equal(window.location.pathname, '/private'); assert.equal(window.location.search, '?q=1');
    assert.equal(Auth.takeReturnTo(), '/');
});
test('nested role rules deny access and guest-only routes redirect authenticated users', async () => {
    setup([{ path: '/admin', authenticated: true, roles: ['ADMIN'], children: [{ path: 'users', component: Page }] }, { path: '/forbidden', component: () => html`forbidden` }, { path: '/login', guestOnly: true, component: Page }, { path: '/', component: () => html`home` }]);
    router.navigate('/admin/users'); await tick();
    assert.equal(window.location.pathname, '/forbidden'); assert.equal(Auth.isAuthenticated(), true);
    router.navigate('/login'); await tick(); assert.equal(window.location.pathname, '/');
});
test('401 removes active protected DOM and redirects only once', async () => {
    setup([{ path: '/private', authenticated: true, component: Page }, { path: '/login', component: () => html`login` }]);
    router.navigate('/private'); await tick(); assert.equal(document.querySelector('#app').textContent, 'protected');
    globalThis.fetch = async () => new Response(null, { status: 401 });
    await Promise.all([Auth.fetch('/a'), Auth.fetch('/b')]); await tick();
    assert.equal(window.location.pathname, '/login'); assert.equal(document.querySelector('#app').textContent, 'login');
});
test('logout during lazy loading never commits a protected component', async () => {
    let resolve;
    const component = lazy(() => new Promise(r => { resolve = r; }));
    setup([{ path: '/private', authenticated: true, component }, { path: '/login', component: () => html`login` }]);
    router.navigate('/private'); await tick();
    globalThis.fetch = async () => new Response(null, { status: 204 }); await Auth.logout();
    resolve(Page); await tick();
    assert.equal(document.querySelector('#app').textContent, 'login');
});
test('offline public shell requires an explicit policy and never authenticates', async () => {
    Auth.configure({ csrfUrl: null, sync: false, offlinePage: '/offline' });
    setup([{ path: '/private', authenticated: true, component: Page }, { path: '/offline', component: () => html`offline` }]);
    router.navigate('/private'); await tick();
    window.dispatchEvent(new Event('offline')); await tick();
    assert.equal(Auth.isAuthenticated(), false); assert.equal(window.location.pathname, '/offline');
});
test('guard loops stop and unsafe route redirects cannot leave the origin', async () => {
    globalThis.fetch = async () => new Response(null, { status: 401 });
    setup([{ path: '/a', authenticated: true, unauthorizedRedirect: '/b', component: Page }, { path: '/b', authenticated: true, unauthorizedRedirect: '/a', component: Page }, { path: '/bad', authenticated: true, unauthorizedRedirect: '//evil.test', component: Page }]);
    router.navigate('/a'); await tick(); assert.equal(router.activeLayers.value.length, 0);
    router.navigate('/bad'); await tick(); assert.equal(window.location.origin, 'http://localhost');
    assert.equal(router.activeLayers.value.length, 0);
});
test('Auth.guard works with the existing beforeEnter API', async () => {
    await Auth.restore();
    const guard = Auth.guard({ roles: ['ADMIN'], forbiddenRedirect: '/denied' });
    assert.equal(await guard({ path: '/admin' }), '/denied');
    assert.equal(await Auth.guard({ authenticated: true })({ path: '/private' }), true);
});
