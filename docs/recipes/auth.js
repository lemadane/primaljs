import { Auth, html, signal, computed, onMount, onDestroy } from "../../src/index.js";

/** Configure Auth once in the composition root, before mounting this form. */
export function RecipeLoginForm({ onSuccess }) {
    const pending = signal(false);
    const error = signal("");
    let alive = true;
    onDestroy(() => { alive = false; });
    const submit = async event => {
        event.preventDefault();
        if (!alive || pending.value) return;
        const form = event.currentTarget;
        const username = form.elements.namedItem("username").value.trim();
        const password = form.elements.namedItem("password");
        if (!username || !password.value) { error.value = "Enter your username and password."; return; }
        pending.value = true;
        error.value = "";
        try {
            // Auth serializes credentials immediately. Clear the application-owned input too.
            let login;
            try { login = Auth.login({ username, password: password.value }); }
            finally { password.value = ""; }
            await login;
            if (!alive) return;
            if (!Auth.isAuthenticated()) { error.value = "Sign-in failed."; return; }
            onSuccess(Auth.takeReturnTo("/dashboard"));
        } catch (failure) {
            if (alive) error.value = failure?.status === 401 ? "Sign-in failed." : "Unable to sign in. Please retry.";
        } finally { if (alive) pending.value = false; }
    };
    return html`<form data-login-form onsubmit=${submit}>
        <label>Username <input name="username" autocomplete="username" required disabled=${pending} /></label>
        <label>Password <input name="password" type="password" autocomplete="current-password" required disabled=${pending} /></label>
        <button disabled=${pending}>Sign in</button><p role="alert">${error}</p>
    </form>`;
}

export function RecipeAccount({ onSignedOut }) {
    const username = computed(() => Auth.user()?.username || "Guest");
    const authenticated = computed(() => Auth.isAuthenticated());
    const pending = signal(false);
    const error = signal("");
    let alive = true;
    onDestroy(() => { alive = false; });
    const logout = async () => {
        if (!alive || pending.value) return;
        pending.value = true;
        error.value = "";
        try {
            await Auth.logout();
            if (alive) onSignedOut();
        } catch (_) {
            if (alive) error.value = "Sign-out was not confirmed. Your server session may still be active. Retry when connected.";
        } finally { if (alive) pending.value = false; }
    };
    // Keep retry available after a failed logout even though Auth is now error/offline.
    return html`<section><p data-account>${username}</p>
        <button data-logout hidden=${computed(() => !authenticated.value && !error.value)} disabled=${pending} onclick=${logout}>Sign out</button>
        <p role="alert">${error}</p></section>`;
}

/** Auth.subscribe binds to the current component owner; no global subscription leaks. */
export function RecipeAuthStatus() {
    const message = signal("");
    Auth.subscribe(state => {
        message.value = ({
            uninitialized: "Session not checked.", checking: "Checking session…",
            authenticated: "Signed in.", unauthenticated: "Signed out or session expired.",
            offline: "Offline. Authentication is not verified.", error: "Unable to verify the session. Retry when connected."
        })[state.status];
    });
    return html`<p data-auth-status role="status">${message}</p>`;
}

/** Safe GET retry; state-changing requests must not be retried automatically. */
export function RecipeOrders() {
    const pending = signal(false);
    const error = signal("");
    const summary = signal("");
    let alive = true;
    let controller = null;
    onDestroy(() => { alive = false; controller?.abort(); });
    const load = async () => {
        if (!alive || pending.value) return;
        pending.value = true;
        error.value = "";
        controller = new AbortController();
        try {
            const response = await Auth.fetch("/api/orders", { signal: controller.signal });
            if (!response.ok) {
                if (alive) error.value = response.status === 403 ? "You do not have permission to view orders." : "Unable to load orders.";
                return;
            }
            const orders = await response.json();
            if (alive) summary.value = `${orders.length} orders available.`;
        } catch (failure) {
            if (alive && failure?.name !== "AbortError") error.value = "Unable to load orders. Check your connection.";
        } finally { if (alive) pending.value = false; }
    };
    onMount(load);
    return html`<section><h2>Orders</h2><p data-orders>${summary}</p>
        <p role="alert">${error}</p><button disabled=${pending} onclick=${load}>Reload orders</button></section>`;
}
