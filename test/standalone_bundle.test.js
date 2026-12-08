import "./setup.js";
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

describe("PrimalJS Standalone ES Module Bundle (Zero Build) Suite", () => {
    let container;

    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    it("imports dist/primal.standalone.js as a zero-dependency ES module and mounts app", async () => {
        const PrimalStandalone = await import("../dist/primal.standalone.js");

        assert.ok(PrimalStandalone.signal, "Exports signal()");
        assert.ok(PrimalStandalone.html, "Exports html()");
        assert.ok(PrimalStandalone.mount, "Exports mount()");
        assert.ok(PrimalStandalone.Boundary, "Exports Boundary");
        assert.ok(PrimalStandalone.createApp, "Exports createApp()");

        const count = PrimalStandalone.signal(5);

        function StandaloneApp() {
            return PrimalStandalone.html`<button class="btn">Val: ${count}</button>`;
        }

        const handle = PrimalStandalone.mount(StandaloneApp, container);

        const btn = container.querySelector("button");
        assert.ok(btn, "Mounts button element");
        assert.equal(btn.textContent, "Val: 5");

        count.value = 10;
        assert.equal(btn.textContent, "Val: 10");

        handle.dispose();
    });

    it("imports dist/primal.min.js as a zero-dependency minified ES module and mounts app", async () => {
        const PrimalMin = await import("../dist/primal.min.js");

        assert.ok(PrimalMin.signal, "Exports signal()");
        assert.ok(PrimalMin.html, "Exports html()");
        assert.ok(PrimalMin.mount, "Exports mount()");
        assert.ok(PrimalMin.createApp, "Exports createApp()");

        const count = PrimalMin.signal(42);

        function MinApp() {
            return PrimalMin.html`<div id="min-app">Minified Val: ${count}</div>`;
        }

        const handle = PrimalMin.mount(MinApp, container);

        const el = container.querySelector("#min-app");
        assert.ok(el, "Mounts element from minified module");
        assert.equal(el.textContent, "Minified Val: 42");

        count.value = 100;
        assert.equal(el.textContent, "Minified Val: 100");

        handle.dispose();
    });
});

for (const bundle of ['../dist/primal.standalone.js', '../dist/primal.min.js', '../primal.min.js']) {
    it(`supports class components in ${bundle}`, async () => {
        const { html, mount, signal } = await import(bundle);
        const container = document.createElement('div');
        class Counter {
            count = signal(0);
            render = () => html`<button onclick=${() => this.count.value++}>${this.count}</button>`;
        }
        const handle = mount(Counter, container);
        try {
            container.querySelector('button').click();
            assert.equal(container.textContent, '1');
        } finally { handle.dispose(); }
    });
}

for (const bundle of ['../primal.js', '../dist/primal.standalone.js', '../dist/primal.min.js', '../primal.min.js']) {
    it(`exports working optional session authentication in ${bundle}`, async () => {
        const { Auth, AuthError } = await import(bundle);
        assert.equal(typeof AuthError, 'function');
        const originalFetch = globalThis.fetch;
        const requests = [];
        globalThis.fetch = async request => {
            requests.push(request);
            if (request.url.endsWith('/csrf')) return Response.json({ csrfToken: 'token' });
            return Response.json({ authenticated: true, user: { username: 'bundle-user', roles: ['ADMIN'] } });
        };
        try {
            Auth.configure({ sync: false });
            assert.equal(requests.length, 0);
            await Auth.login({ username: 'bundle-user', password: 'example' });
            assert.equal(Auth.hasRole('ADMIN'), true);
            assert.equal(requests[1].headers.get('X-CSRF-Token'), 'token');
            globalThis.fetch = async () => new Response(null, { status: 401 });
            assert.equal((await Auth.fetch('/api/orders')).status, 401);
            assert.equal(Auth.isAuthenticated(), false);
        } finally { Auth.dispose(); globalThis.fetch = originalFetch; }
    });
}
