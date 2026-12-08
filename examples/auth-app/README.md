# PrimalJS components and Auth example

This is a runnable frontend reference for humans and AI agents. The UI imports the [tested recipes](../../docs/recipes/README.md) directly, so the documentation and example share actual component code.

From the repository root:

```bash
npm install
npm run example:auth
```

Open **http://127.0.0.1:4173/**. Use that exact host; the fixture rejects other Host values. Set `PORT` to select another port.

| Username | Password | Roles |
| --- | --- | --- |
| `reader` | `primal-demo` | `USER` |
| `admin` | `primal-demo` | `ADMIN` |

The Node server is a **development/test fixture only**. It uses fixed public credentials, process-local sessions and local HTTP cookies; it has no production user store, password hashing, rate limiting or distributed storage. It binds only to loopback. Use your backend framework's established security facilities for production and follow [AUTH.md](../../docs/AUTH.md). Do not deploy this fixture.

## Try the flows

1. Open Home. Change the greeting and click the class counter to see reactive composition without recreating components.
2. Open Dashboard while signed out. The guard waits for session verification and sends you to the guest-only login route.
3. Try an incorrect password, then sign in as `reader`. The form clears the password and returns to Dashboard after success.
4. Refresh Dashboard. Auth restores using the browser-managed HttpOnly cookie.
5. Enter `#/admin` directly. The reader is sent to Access denied. The backend independently returns 403 from `/api/admin` for this account.
6. Sign out, then sign in as `admin`. The Admin navigation link becomes visible and the guarded page is accessible.
7. While on a protected page, select Offline in browser developer tools. The public offline shell opens; Auth does not claim an authenticated session. Go online again and use Recheck session to return to Dashboard.
8. Open a second tab to the same app. Login/logout signals trigger backend revalidation in the other tab through Auth's BroadcastChannel support.

To simulate server expiration from the browser console:

```js
const { Auth } = await import('/src/index.js');
await Auth.fetch('/api/demo/expire', { method: 'POST' });
await Auth.fetch('/api/orders'); // 401 removes the protected view and routes to login.
```

The fixture also expires sessions after fifteen minutes. No credentials, user profiles or sessions are persisted in browser storage. Closing/restarting the server discards all server-side sessions. There is no service worker or offline cache in this example.

## Files and ownership

- `app.js` configures Auth once, creates routes, mounts the shell, and returns an explicit `dispose()` method.
- `main.js` starts the app. On full page unload the browser releases its resources; embedded applications should call the returned disposer when removing the app.
- `index.html` supplies the host element and minimal styles.
- `server.js` serves a restricted set of example/library files and the isolated API fixture. Importing it does not start a server.
- `server.test.js` checks cookies, CSRF, backend role enforcement, logout and static-file restrictions.
- `browser.test.js` drives login, refresh, role denial, logout, expiration and offline recovery in Chromium.

Auth errors/status are rendered outside the route outlet. This keeps retry and logout-failure messages visible when the router removes a protected view. The offline page is public and offers no protected business data. `Auth.fetch()` sends CSRF headers for login/logout; the fixture validates them and rotates the session and token on login.

## Verification

```bash
npm run test:examples
npx playwright install chromium
npm run test:auth-example
```

Tests use fresh ephemeral servers; they do not need the interactive server running. Tests and the development server add no npm runtime dependencies.

To use a real backend, serve the frontend with that backend's same-origin API, or explicitly configure trusted origins, credentials and backend CORS. Remove the fixture credentials text from the Login page. Keep the existing Auth recipes and replace the example's domain-specific pages. Both backend and frontend must exclude sensitive responses from caching.
