import { Auth, html, computed, signal, register, createRouter, mount, onDestroy } from "../../src/index.js";
import { RecipeLoginForm, RecipeAccount, RecipeAuthStatus, RecipeOrders } from "../../docs/recipes/auth.js";
import { RecipeComposition } from "../../docs/recipes/components.js";

register(RecipeLoginForm, RecipeAccount, RecipeAuthStatus, RecipeOrders, RecipeComposition);

export function startAuthExample(target = "#app") {
    Auth.configure({ forbiddenPage: "/forbidden", guestPage: "/dashboard", offlinePage: "/offline" });
    const Home = () => html`<h1>PrimalJS components and Auth</h1><p>Open Dashboard to sign in.</p><RecipeComposition />`;
    const Login = () => html`<h1>Sign in</h1><p>Local fixture: admin or reader, password primal-demo.</p>
        <RecipeLoginForm onSuccess=${path => router.navigate(path)} />`;
    const Dashboard = () => html`<h1>Dashboard</h1><RecipeOrders />`;
    const Admin = () => html`<h1>Administration</h1><p>This route requires ADMIN. The backend also checks access to /api/admin.</p>`;
    const router = createRouter({
        auth: Auth,
        mode: "hash", // Run from a subdirectory without server-side SPA rewrites.
        routes: [
            { path: "/", component: Home },
            { path: "/login", guestOnly: true, component: Login },
            { path: "/dashboard", authenticated: true, component: Dashboard },
            { path: "/admin", roles: ["ADMIN"], component: Admin },
            { path: "/forbidden", component: () => html`<h1>Access denied</h1>` },
            { path: "/offline", component: () => html`<h1>Offline</h1><p>This public shell grants no authenticated or cached business access.</p>` }
        ]
    });
    function Shell() {
        const canAdmin = computed(() => Auth.hasRole("ADMIN"));
        const message = signal("");
        let alive = true;
        onDestroy(() => { alive = false; });
        const restore = async () => {
            message.value = "";
            try {
                await Auth.restore();
                if (alive) router.navigate(Auth.isAuthenticated() ? "/dashboard" : "/login");
            } catch (_) { if (alive) message.value = "Session verification failed. Try again when connected."; }
        };
        return html`<header><nav aria-label="Main">
            <a href="#/">Home</a> <a href="#/login">Sign in</a> <a href="#/dashboard">Dashboard</a>
            <a href="#/admin" hidden=${computed(() => !canAdmin.value)}>Admin</a></nav>
            <RecipeAuthStatus /><RecipeAccount onSignedOut=${() => router.navigate("/login")} />
            <button onclick=${restore}>Recheck session</button><p role="alert">${message}</p></header>
            <main>${router.RouterView()}</main>`;
    }
    const app = mount(Shell, target);
    // Public startup restores too; a simultaneous protected guard shares this request.
    Auth.restore().catch(() => {});
    return { router, dispose() { router.destroy(); app.dispose(); Auth.dispose(); } };
}
