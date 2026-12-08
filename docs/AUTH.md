# PrimalJS Auth

Auth is an optional frontend integration for backend sessions. It uses browser-managed cookies, native Fetch, existing PrimalJS signals and component ownership, and no additional dependencies. It does not validate passwords, generate sessions, store session credentials, or enforce backend permissions.

```js
import { Auth, AuthError } from '@lemadane/primaljs';
// Or: import { Auth, AuthError } from '@lemadane/primaljs/auth';
// Browser bundles and primal.js also export Auth and AuthError.
```

Importing Auth makes no requests and registers no listeners or timers. Configure it once, before creating components or routers. Configuration installs online/offline listeners and, where supported, a BroadcastChannel; it does not verify a session. There is no polling. Unused Auth can be removed by ESM tooling supporting tree-shaking; the prebuilt standalone bundles include it. The package does not declare all modules side-effect-free because existing component registration has side effects.

## Configuration and startup

```js
Auth.configure({
    loginUrl: '/api/auth/login',
    logoutUrl: '/api/auth/logout',
    sessionUrl: '/api/auth/session',
    csrfUrl: '/api/auth/csrf',
    csrfHeader: 'X-CSRF-Token',
    credentials: 'same-origin',
    loginPage: '/login',
    forbiddenPage: '/forbidden',
    guestPage: '/',
    offlinePage: null, // Optional PUBLIC offline shell, never authenticated access.
    sync: true
});

try {
    await Auth.restore(); // Refresh, direct navigation, application or PWA startup.
} catch (error) {
    // Show a connectivity/retry message; do not assume the session expired.
}
```

All shown options are defaults except `forbiddenPage`, which defaults to `null` (deny navigation). `baseUrl` defaults to the document URL. Non-browser use requires an explicit absolute `baseUrl`. This singleton is intended for a browser application, not shared authentication across SSR requests. Relative endpoints resolve against `baseUrl`. `trustedOrigins` defaults to `[]`. `channelName` can isolate applications that share an origin; its default includes the resolved session URL. `sync: false` disables BroadcastChannel synchronization.

Configuration replaces the previous configuration and disposes its resources and subscriptions. Recreate router subscriptions after reconfiguration. `Auth.dispose()` cancels pending requests, closes the channel, removes listeners and subscriptions, clears memory, and returns status to `uninitialized`. It does **not** invalidate a server session. Call it at application teardown, after disposing the router. Browser Fetch may have already delivered a request to the server before cancellation.

## Login, logout and errors

```js
async function submitLogin(form, router) {
    const passwordInput = form.elements.namedItem('password');
    const pending = Auth.login({
        username: form.elements.namedItem('username').value,
        password: passwordInput.value
    });
    passwordInput.value = '';
    try {
        await pending;
        if (Auth.isAuthenticated()) router.navigate(Auth.takeReturnTo('/'));
    } catch (error) {
        // Show a generic failure; never log credentials or backend response bodies.
        form.querySelector('[role="alert"]').textContent =
            error.status === 401 ? 'Sign-in failed.' : 'Unable to sign in. Please try again.';
    }
}

async function signOut(router) {
    try {
        await Auth.logout();
        router.navigate('/login', { replace: true });
    } catch (error) {
        // Logout was not confirmed. A server session may still exist.
        // Display an error and let the user retry explicitly.
    }
}
```

Passwords are used only as the request body and never copied into Auth state, storage, broadcasts, diagnostics, or error objects. Applications must clear their own input elements and credential references. JavaScript cannot guarantee physical memory erasure.

`login()` and `restore()` resolve to the public user or `null`. `logout()` resolves to `null` after a successful HTTP response or 401. Non-success responses reject with `AuthError` (`code`, numeric `status`); examples include `unauthenticated`, `forbidden`, `http`, `csrf`, `invalid-csrf`, `invalid-session`, `untrusted-origin`, `unsafe-redirect`, and `operation-in-progress`. Network and cancellation errors retain their native types. Errors never include backend bodies. Abort or superseded work cannot overwrite a newer session.

Concurrent restorations share a promise. Concurrent login/logout attempts are rejected with `operation-in-progress`; disable the submit button while awaiting a mutation. Restoration requested during a mutation waits for it and then verifies the backend. Auth never automatically retries a write. A network failure during login/logout can leave the server outcome unknown: explicitly restore or retry according to your application's policy.

## State, subscriptions and components

| Status | Meaning |
| --- | --- |
| `uninitialized` | No verified state yet, or disposed |
| `checking` | Verification or session mutation in progress |
| `authenticated` | Backend response verified the current session |
| `unauthenticated` | Backend rejected the session or confirmed logout |
| `offline` | Browser reported loss of connectivity |
| `error` | Verification/request failed; not evidence of session expiration |

`Auth.isAuthenticated()` is true only for `authenticated`. Offline and error states clear the public profile rather than imply current verification. `Auth.user()` returns an immutable public profile or `null`. The allowlisted fields are `id`, `username`, `name`, `email`, `avatarUrl` (string/number), and a frozen array of string `roles`. Extra backend fields are discarded. Return only public data from your server and custom mapper.

`status()`, `user()` and the role helpers read a PrimalJS signal, so they work inside `computed()` and `effect()`:

```js
import { Auth, computed, html, onDestroy } from '@lemadane/primaljs';

export function AccountSummary() {
    const name = computed(() => Auth.user()?.username || 'Guest');
    const status = computed(() => Auth.status());
    const canManage = computed(() => Auth.hasAnyRole(['ADMIN', 'MANAGER']));
    const unsubscribe = Auth.subscribe(state => {
        // Update an application indicator using state.status/state.user/state.error.
    });
    onDestroy(unsubscribe); // Optional: subscribe already binds to component destruction.
    return html`<section><p>${name} (${status})</p><button disabled=${computed(() => !canManage.value)}>Manage</button></section>`;
}
```

`subscribe(callback)` immediately receives a frozen `{ status, user, error }` snapshot and returns an idempotent unsubscribe function. Outside a component, call that function yourself. Callback errors are isolated from authentication operations. `hasRole('ADMIN')`, `hasAnyRole(['ADMIN', 'MANAGER'])`, and `hasAllRoles(['ADMIN', 'MANAGER'])` are presentation helpers only. The backend must check permissions for every operation.

## Routing

Use the existing route-definition API; PrimalJS does not have a static `Router.add()` method:

```js
import { Auth, createRouter, html } from '@lemadane/primaljs';

const Home = () => html`<h1>Home</h1>`;
const Login = () => html`<h1>Sign in</h1>`; // Supply your login form here.
const Dashboard = () => html`<h1>Dashboard</h1>`;
const Admin = () => html`<h1>Administration</h1>`;
const Forbidden = () => html`<h1>Access denied</h1>`;

const router = createRouter({
    auth: Auth,
    routes: [
        { path: '/', component: Home },
        { path: '/login', component: Login, guestOnly: true },
        { path: '/dashboard', component: Dashboard, authenticated: true },
        { path: '/admin', component: Admin, roles: ['ADMIN', 'MANAGER'],
          unauthorizedRedirect: '/login', forbiddenRedirect: '/forbidden' },
        { path: '/forbidden', component: Forbidden }
    ]
});
```

Roles imply authentication and use **any-role** matching. Parent and child rules are both checked. `guestOnly` redirects verified users to `guestPage`, overridden by route `guestRedirect`. Missing authentication redirects to `loginPage`, overridden by `unauthorizedRedirect`. Missing permissions redirect to `forbiddenPage`, overridden by `forbiddenRedirect`. All Auth redirects must be local absolute paths; URL schemes, protocol-relative paths, backslashes and unsafe encoded paths are rejected. Self redirects are cancelled and declarative Auth redirect chains are limited to ten steps.

Protected components and lazy loaders wait for initial verification. Rules are checked again after asynchronous loaders finish so logout during loading cannot commit a protected component. A 401 from `Auth.fetch()` clears active declarative protected views and sends their router through the login guard. Public routes do not automatically redirect on a 401. Offline/error states remove active protected views. After recovery, navigate again to the intended protected page. No Auth behavior is added to existing public routes.

`Auth.takeReturnTo(fallback)` consumes the last local destination denied by a guard, including query and fragment. Use it only after successful login. It is held in memory; full page reloads discard it. No untrusted query parameter is automatically used as a redirect.

For custom existing guards, use `beforeEnter: Auth.guard({ authenticated: true, roles: ['ADMIN'] })`. This guards entry only. For automatic removal of an active view on expiration, use declarative rules with `auth: Auth`. Custom all-role requirements can compose `Auth.guard()` with `Auth.hasAllRoles()`. Denied verification without a configured destination leaves the protected outlet empty; render a status/retry UI outside the outlet. Frontend route guards never secure an API.

## Auth.fetch and CSRF

```js
const controller = new AbortController();
const response = await Auth.fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: '123', quantity: 1 }),
    signal: controller.signal
});
if (response.status === 403) {
    // Permission or CSRF failure; the valid session is not destroyed.
} else if (response.ok) {
    const order = await response.json();
}
```

Requires modern browsers with native Fetch, AbortController and `AbortSignal.any` (for combining caller cancellation with disposal). Accepts Fetch string/URL/Request inputs and options. The original native Response is returned without consuming its body; HTTP errors do not reject `Auth.fetch()`. A 401 invalidates session/user/CSRF state and notifies subscribers once per session transition. A 403 preserves authentication and invalidates the cached CSRF token for the next explicitly initiated request. Network errors reject and set offline/error status; cancellation does not expire a session. Use native `fetch` for unrelated/public endpoints whose 401 should not affect Auth.

Security overrides: every request uses `cache: 'no-store'` and `redirect: 'error'`, including when supplied in a Request or options. Redirecting REST endpoints must be changed to return direct API responses. Credentials default to configured policy (including for Request inputs); explicit `options.credentials` overrides it. Other Fetch options pass through. CSRF preparation failures reject before the application request is sent. No response is automatically retried. AbortSignal cancels the caller's request; a shared CSRF retrieval can finish for other callers, but the cancelled write is not sent.

The first unsafe request (all methods except GET/HEAD/OPTIONS, including login/logout) retrieves a CSRF token. Retrieval is deduplicated. Tokens live only in memory and are invalidated on session transitions, revalidation, offline changes, and 403. `extractCsrf` receives a native Response and may be asynchronous:

```js
Auth.configure({
    csrfUrl: '/security/csrf',
    csrfHeader: 'X-XSRF-TOKEN',
    extractCsrf: async response => (await response.json()).data.token,
    mapSession: async response => {
        const body = await response.json();
        return { authenticated: body.loggedIn === true, user: body.profile };
    }
});
```

Set `csrfUrl: null` only when the backend implements another adequate CSRF defense. The backend must validate tokens, including for login/logout, and reject unsafe simple requests as appropriate. SameSite alone is not a complete CSRF strategy. Auth does not read cookies, including non-HttpOnly CSRF cookies: adapt a backend endpoint or the response extractor instead.

## Backend contract and framework integration

| Endpoint | Request | Successful response |
| --- | --- | --- |
| `POST /api/auth/login` | JSON `{ "username": "lemuel", "password": "..." }` | JSON session below plus backend `Set-Cookie` |
| `GET /api/auth/session` | Browser cookie | JSON session below; 401 when expired/invalid |
| `GET /api/auth/csrf` | Browser cookie | `{ "csrfToken": "backend-generated-token" }` |
| `POST /api/auth/logout` | Browser cookie and CSRF header | 204 after invalidating session and expiring cookie |

```json
{
  "authenticated": true,
  "user": { "id": "user-uuid", "username": "lemuel", "roles": ["ADMIN"] }
}
```

A session response with `authenticated` other than literal `true` is unauthenticated. Invalid credentials should return 401 with a generic message; forbidden actions should return 403. Non-success login/session/logout responses reject. Configure endpoints and response mappers for Rustify, Laravel Rust, Laravel PHP, Spring Boot, Elysia, Express, Fastify or any REST backend. Enable that framework's server session middleware, CSRF validation and authorization; expose the contract above or adapt its public profile/CSRF response. No framework-specific package or JWT is required.

For an explicitly trusted cross-origin API:

```js
Auth.configure({
    loginUrl: 'https://api.example.com/auth/login',
    logoutUrl: 'https://api.example.com/auth/logout',
    sessionUrl: 'https://api.example.com/auth/session',
    csrfUrl: 'https://api.example.com/auth/csrf',
    trustedOrigins: ['https://api.example.com'],
    credentials: 'include'
});
```

Trust applies to the exact origin, not subdomains or suffix matches. Trust only APIs allowed to receive your bodies and CSRF headers. The backend needs an explicit allowed frontend origin, credentialed CORS, allowed CSRF/content headers and methods, and compatible cookie policies. Browser third-party-cookie restrictions can still prevent cross-site sessions. HTTPS is required in production; local HTTP development remains supported.

The server owns password validation, session ID generation/rotation/storage, expiration, fixation prevention, logout, authorization, rate limiting and security logging. Prefer a cookie such as `__Host-Session=<opaque>; Secure; HttpOnly; SameSite=Lax; Path=/`, without Domain, where deployment permits. Choose SameSite/expiration for your threat model; cross-site cookies need `SameSite=None; Secure`. Session identifiers must never enter localStorage, sessionStorage, IndexedDB, URLs, or frontend response profiles. HttpOnly reduces credential exposure but XSS can still act as the user. Continue using escaped templates, a suitable CSP and safe DOM APIs.

These choices follow the [OWASP Session Management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [OWASP CSRF Prevention guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). They do not constitute a security audit of an application or backend.

## Cross-tab and PWA behavior

BroadcastChannel sends only `{ type: 'login' | 'logout' | 'expired' }`. Receiving tabs revalidate against the backend; they never accept a broadcast as proof of authentication. Received notifications are not rebroadcast during revalidation, preventing loops. No sensitive data is broadcast. Without BroadcastChannel, tabs remain independent and detect expiration through verification or API responses. Online events revalidate; there is no polling or idle timeout timer.

Offline access is denied by protected guards. To explicitly allow an offline application shell, configure `offlinePage: '/offline'` and make that route public. It does not grant roles or server-verified authentication. Auth does not persist users or business data. Applications implementing offline operations must independently define secure data access, retention and synchronization policies.

Auth uses no-store requests, but JavaScript cannot override an arbitrary service worker's cache logic. Your service worker **must** exclude authentication and sensitive API paths from CacheStorage and offline fallbacks. Send `Cache-Control: no-store` on server responses too. For example, before your worker's asset-cache handler:

```js
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(fetch(event.request)); // Network only; never cache/fallback.
        return;
    }
    // Your static-asset caching strategy belongs here.
});
```

Adjust this rule for configured paths and cross-origin APIs. Do not cache sensitive JSON, passwords, session IDs or credentials in IndexedDB or CacheStorage. A previously installed service worker must also be updated; Auth cannot repair its existing cache policy.

## Migration and verification

Existing applications and route definitions continue to work unchanged. Configure Auth only when needed; add `auth: Auth` and explicit route rules to adopt automatic guards. No runtime dependency, TypeScript, JSX or JWT is added.

Run `npm run build`, `npm test`, `npm run test:examples`, and `npm run test:e2e`. Auth's isolated tests mock backend responses; validate your real session cookies, CORS, CSRF enforcement, service worker exclusions and authorization against your deployed backend separately.


## Executable integration example

See the [local Auth app](../examples/auth-app/README.md) and [tested recipes](recipes/README.md) for working components, protected/guest/role routing, cancellation and offline recovery. The [AI guide](AI_GUIDE.md) explains how to adapt them using verified APIs.
