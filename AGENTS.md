# Working on PrimalJS

PrimalJS uses plain JavaScript ES modules, tagged HTML templates and direct DOM updates. Start with [docs/AI_GUIDE.md](docs/AI_GUIDE.md) and choose a tested [recipe](docs/recipes/README.md) before building a component or Auth integration.

## Rules

- Inspect `src/index.js`, the relevant implementation, and nearby tests before using or changing APIs. Do not invent APIs such as `Router.add()`.
- Preserve existing behavior and user edits. Prefer small changes and existing primitives. Do not introduce React, JSX, TypeScript, or third-party runtime dependencies.
- Component functions and class `render()` methods execute once per mount. Use `signal()` and `computed()` for changing values; preserve signals across component boundaries.
- Register named components used in template tags. Use `Load` for dynamic component selection. Do not manually call a child component when it needs a separate lifecycle owner.
- Use escaped `html` interpolations for untrusted text. Never use `unsafeHtml` for user or backend data.
- Register lifecycle hooks synchronously during component creation. Release listeners, subscriptions and pending requests; ignore async completions after disposal.
- Use `Auth` as the authentication source of truth. Configure it once at application startup before creating routers/components. Do not store passwords or session credentials in browser storage or create parallel authentication state.
- Frontend roles and guards control presentation only. Backends must enforce authorization. A network error is not confirmed session expiration or successful logout.
- Keep Auth optional. Public applications must not acquire authentication requests, listeners or timers merely by importing the library.
- Keep examples honest: the local Auth fixture is for development/tests, not production backend security.

## Workflow and verification

1. Identify the task, inspect current exports, and read the closest executable recipe and its tests.
2. Implement the smallest compatible change, including loading/error/cancellation paths where applicable.
3. Add behavioral tests for meaningful new behavior. Do not add tests that only repeat implementation details.
4. Run the narrow test first. For recipe/example changes run `npm run test:examples`; for Auth example browser behavior run `npm run test:auth-example`.
5. For library changes run `npm run build` before `npm test` (standalone tests import generated bundles). Run `npm run test:e2e` for relevant DOM/router/browser changes. Run `git diff --check`.
6. If changing published files, inspect `npm pack --dry-run`. Report actual checks, skips and limitations. Do not claim an audit or production backend verification from fixture tests.

Public source exports are in `src/index.js`; Auth's subpath is `src/auth/index.js`. The standalone build uses an explicit module list in `scripts/build-standalone.js`. Update exports, build integration, docs and tests together when adding library APIs. Do not mark the entire package side-effect-free: component registration has side effects.

Do not commit, push, tag, publish or deploy unless requested. A published GitHub release triggers npm publication; a normal push does not.
