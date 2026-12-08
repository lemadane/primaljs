# Building PrimalJS with AI agents

Start with [AGENTS.md](../AGENTS.md), then choose an [executable recipe](recipes/README.md). These instructions describe this repository's actual APIs; they are not a separate framework or code generator.

## A reliable task workflow

1. Identify the expected behavior and the closest existing component. Read its implementation and test before editing.
2. Verify imports in [src/index.js](../src/index.js) or [src/auth/index.js](../src/auth/index.js). The package exports are in `package.json`.
3. Choose a recipe below and adapt its business behavior. Keep state and lifecycle ownership clear.
4. Implement success, loading, validation, failure and disposal behavior. Preserve user work and unrelated functionality.
5. Run the relevant behavioral tests. For library changes rebuild bundles before the full unit suite.
6. Report what changed, actual checks, and any remaining browser/backend limitations.

A useful application task prompt:

```text
Build a PrimalJS component for [behavior]. First read the project's AGENTS.md,
the PrimalJS AI guide and the nearest tested recipe. Verify each imported API.
Use plain JavaScript, signals, escaped templates and lifecycle cleanup.
Reuse Auth for session integration. Include loading, failure and disposal
behavior. Run the relevant tests and report actual results.
```

For a project consuming the npm package, merge a short pointer into that project's agent instructions:

```text
For PrimalJS tasks, read node_modules/@lemadane/primaljs/docs/AI_GUIDE.md
and its linked recipes. Verify APIs against that installed version.
```

The npm package includes this guide, instructions, executable recipes and the local Auth example. Agent tools differ in instruction discovery: dependency documentation is not guaranteed to be loaded automatically. Use the pointer in the instruction format your agent supports, or explicitly include it in the task prompt. Do not overwrite an application's existing rules.

## Architecture and API map

| Concern | Verified public APIs | Reference |
| --- | --- | --- |
| State | `signal`, `computed`, `effect`, `batch`, `untrack` | `src/signal.js` |
| Components/templates | `html`, `register`, `Load`, `mount`, `unmount` | `src/html.js`, `src/load.js`, `src/component.js` |
| Ownership | `onMount`, `onDestroy`, `getCurrentContext` | `src/lifecycle.js`, `src/owner.js` |
| Routes | `createRouter`, `Router`, `RouteOutlet`, `useRoute`, `navigate`, `lazy` | `src/router.js` |
| Authentication | `Auth`, `AuthError` | [Auth guide](AUTH.md) |
| Application setup | `createApp`, `activate`, `hydrate` | `src/app.js`, `src/activate.js` |

Function components execute once per mount. Class components receive props in their constructor and expose `render()`, which also runs once per mount. There is no React-style rerender loop, JSX compiler, virtual DOM or implicit hook naming convention.

Read signal values with `.value` in JavaScript. Interpolate the signal or computed object in a template when the DOM should remain reactive. Pass a signal to a child when that child should observe future changes. Named template components need `register(...)`; their child owners are created by the renderer. Use `Load` for changing components instead of calling component functions inside computed values.

Create lifecycle hooks and computed values synchronously during component creation so the current owner can clean them up. For native listeners use `onMount` plus `onDestroy` or existing helpers such as `onKey`. For requests, create an AbortController and abort on destruction. Also check an `alive` flag before applying async results: injected services may ignore cancellation.

## Choose a working recipe

| Task | Implementation | What the tests check |
| --- | --- | --- |
| Function components and reactive props | `RecipeGreeting`, `RecipeComposition` in [components.js](recipes/components.js) | Child updates and stable DOM identity |
| Class component state | `RecipeCounter` in [components.js](recipes/components.js) | Signal/computed updates from button clicks |
| Forms and validation | `RecipeProfileForm` in [components.js](recipes/components.js) | Empty input, duplicate submit, failed save, retry and cleanup |
| Login and safe return navigation | `RecipeLoginForm` in [auth.js](recipes/auth.js) | Input clearing, generic failure, safe destination, no late navigation |
| Logout and error handling | `RecipeAccount` in [auth.js](recipes/auth.js) | No false logout confirmation; retry remains available |
| Authentication-aware UI | `RecipeAuthStatus` in [auth.js](recipes/auth.js) | State updates and subscription cleanup |
| API reads and cancellation | `RecipeOrders` in [auth.js](recipes/auth.js) | 403 preserves authentication; unmount cancels pending work |
| Public/protected/role/guest routing | [Auth app](../examples/auth-app/app.js) | Browser login, refresh, role denial, logout, expiration and offline recovery |

The recipes use repository-relative imports so they execute directly in tests and in the browser example. In your own project, change the library imports to `@lemadane/primaljs` (and optionally `@lemadane/primaljs/auth`). Adapt endpoint paths and business callbacks rather than copying the development backend.

## Authentication rules

Configure Auth once in the composition root before creating routers and components. Importing it alone starts no authentication requests. Do not configure or dispose the global singleton inside individual page components; dispose it during application teardown after router and component cleanup.

The public methods are `configure`, `login`, `logout`, `restore`, `status`, `user`, `isAuthenticated`, `hasRole`, `hasAnyRole`, `hasAllRoles`, `subscribe`, `fetch`, `guard`, `takeReturnTo`, and `dispose`. See [AUTH.md](AUTH.md) for exact options and contracts.

Use `computed(() => Auth.user()?.username || 'Guest')` for reactive names. `const user = Auth.user()` is a snapshot. `Auth.subscribe()` binds to the current component owner; outside components, retain and call its unsubscribe function.

Use `createRouter({ auth: Auth, routes: [...] })` with `authenticated`, `roles`, or `guestOnly` route fields. Roles imply authentication and use any-role semantics. Parent and child route rules both apply. The backend still enforces every permission. A manually entered URL is not blocked by hiding a link; guard the route too.

Use `Auth.fetch()` for authenticated APIs. It supplies credentials and configured CSRF protection, returns a native Response, handles 401 expiration and preserves sessions on 403. Check `response.ok` yourself. An unsafe write is never automatically retried. This API intentionally forces no-store and rejects redirects. Use native `fetch()` for unrelated public services.

Distinguish `uninitialized`, `checking`, `authenticated`, `unauthenticated`, `offline` and `error`. Only `authenticated` means a backend-verified session. Do not treat network failures as logout. Show verification/retry status outside the route outlet so it remains visible when a protected view is removed.

Only navigate after successful login and verification; use `Auth.takeReturnTo()` instead of accepting a query string redirect. Clear password inputs immediately after passing credentials to Auth. Keep passwords/session credentials out of browser storage, logs, reactive state and debugging output.

Offline behavior is an explicit public-shell policy. Configure `offlinePage` only with a public route; it grants no server permissions or cached business-data access. Online events revalidate, and the example's Recheck session button navigates to the recovered view. Service workers must exclude authentication and sensitive API responses from caching.

## Common mistakes and corrections

| Mistake | Correct approach |
| --- | --- |
| Calling `Router.add()` | Use `createRouter({ routes: [...] })`; no static `Router.add` exists |
| Importing `useState`, `useEffect`, or React | Use verified PrimalJS `signal`, `computed`, `effect` and lifecycle APIs |
| Interpolating `count.value` for live text | Interpolate `count`, or a `computed` value |
| Expecting `render()` to rerun | Derive changing values with signals/computed objects |
| Passing a plain snapshot as a reactive prop | Pass the signal object to the child |
| Calling an async child component manually | Use renderer-managed composition and put async work in owned callbacks |
| Registering `onDestroy` after an `await` | Register synchronously while the component owner is active |
| Rendering API strings with `unsafeHtml` | Use escaped `html` interpolation |
| Duplicating Auth state with `loggedIn = true` | Read `Auth.isAuthenticated()` reactively |
| Redirecting in a logout `finally` block | Navigate only after confirmed success; show errors otherwise |
| Treating any HTTP failure as an expired session | Distinguish 401, 403, server failures and connectivity problems |
| Saving a session token in localStorage | Let the browser manage the backend's HttpOnly session cookie |
| Treating a role-based link as authorization | Guard routes for UX and enforce authorization on the backend |
| Using the local demo server in production | Integrate a real backend's session, CSRF and authorization facilities |

## Verification commands

```bash
# Executable recipes, fixture contract, and existing example tests
npm run test:examples

# Run the local example, then open the printed loopback URL
npm run example:auth

# Real browser exercise of the runnable Auth example
npm run test:auth-example

# Library and distribution changes
npm run build
npm test
npm run test:e2e

# Whitespace and npm package content checks
git diff --check
npm pack --dry-run
```

Browser tests require the existing Playwright dev dependency and its browser binaries. Install Chromium with `npx playwright install chromium` for the Auth example; the full cross-browser suite also uses Firefox/WebKit. Report unavailable browsers honestly. Never claim that fixture tests verify a deployed backend or an independent security audit.

When adding a recipe, export executable JavaScript, link it from the recipe index, test observable behavior in `recipes.test.js`, and include it in package contents if it belongs in the published guide. Keep instructions aligned with the actual API rather than maintaining a second implementation in Markdown.
