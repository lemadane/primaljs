import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuthExampleServer } from "./server.js";

test("fixture enforces cookies, CSRF and backend roles and revokes sessions", async () => {
    const server = createAuthExampleServer();
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    let cookie = "", csrf = "";
    const request = async (path, options = {}) => {
        const response = await fetch(origin + path, { ...options, headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json", "X-CSRF-Token": csrf, ...options.headers } });
        if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
        return response;
    };
    try {
        assert.equal((await request("/api/auth/session")).status, 401);
        csrf = (await (await request("/api/auth/csrf")).json()).csrfToken;
        const anonymousCookie = cookie;
        assert.equal((await request("/api/auth/login", { method: "POST", body: JSON.stringify({ username: "reader", password: "primal-demo" }), headers: { "X-CSRF-Token": "bad" } })).status, 403);
        const login = await request("/api/auth/login", { method: "POST", body: JSON.stringify({ username: "reader", password: "primal-demo" }) });
        assert.equal(login.status, 200); assert.notEqual(cookie, anonymousCookie);
        assert.match(login.headers.get("set-cookie"), /HttpOnly/);
        assert.equal(login.headers.get("cache-control"), "no-store");
        assert.equal((await request("/api/orders")).status, 200);
        assert.equal((await request("/api/admin")).status, 403);
        assert.equal((await request("/api/auth/session")).status, 200);
        csrf = (await (await request("/api/auth/csrf")).json()).csrfToken;
        assert.equal((await request("/api/auth/logout", { method: "POST" })).status, 204);
        assert.equal((await request("/api/auth/session")).status, 401);
        assert.equal((await request("/package.json")).status, 404);
        assert.equal((await request("/examples/auth-app/server.js")).status, 404);
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
