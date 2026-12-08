# Tested PrimalJS recipes

These are executable JavaScript modules, not pseudocode. They are imported by the [runnable Auth example](../../examples/auth-app/README.md) and tested by `npm run test:examples`.

- [components.js](components.js): function/class components, reactive child props, composition, validation, pending/error/success states and cancellation.
- [auth.js](auth.js): login, logout, reactive account/status UI, safe return navigation, authenticated Fetch and request cleanup.
- [Auth app composition root](../../examples/auth-app/app.js): configure once, public/protected/role/guest routes, role-aware navigation, startup restoration, public offline shell and teardown.
- [Behavioral tests](recipes.test.js): use these repository tests as the pattern for testing adaptations. Test source is available in GitHub; it is not shipped as a runtime requirement.

Read [AI_GUIDE.md](../AI_GUIDE.md) for verified API names and common mistakes, and [AUTH.md](../AUTH.md) for the complete session contract.

## Adapting a recipe

1. Copy only the component(s) relevant to your task. Replace the repository-relative framework imports with imports from `@lemadane/primaljs`.
2. Keep UI state in signals and changing derived values in computed objects. Preserve the lifecycle cleanup and async completion checks.
3. Inject your real business operation (for example `save`) or configure Auth endpoints in the application root. Never copy fixture session storage into a production backend.
4. Register named components used in templates, then mount from the application's existing composition root.
5. Adapt the behavioral tests to verify the desired result, failure paths and disposal. Do not assert private framework implementation details.

The profile form accepts `save({ name }, { signal })`. Validation trims and rejects empty names, duplicate submissions are ignored while pending, failed saves preserve input, and successful saves reset it. A save adapter should honor cancellation, but the component also ignores results after destruction.

Login takes an `onSuccess(path)` callback. Logout takes `onSignedOut()`. Use the application's router in those callbacks. A component's destruction does not dispose the shared Auth singleton; the application owns it.

The orders recipe uses a GET request with an AbortSignal. To submit a write with the same configured Auth client:

```js
const response = await Auth.fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: '123', quantity: 1 }),
    signal: controller.signal
});
if (!response.ok) {
    // Show the appropriate error. Do not blindly retry this write.
}
```

This write snippet requires your backend's orders endpoint; the local example fixture exposes read-only orders. CSRF behavior itself is exercised by login/logout in the runnable example and by the library's Auth tests.
