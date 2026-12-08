import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

let playwright;
try {
    playwright = await import("playwright");
} catch (_) {}

let port;
let server;
let authWriteCount = 0;

function getMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
        case ".html": return "text/html";
        case ".js": return "text/javascript";
        case ".css": return "text/css";
        case ".json": return "application/json";
        default: return "application/octet-stream";
    }
}

before(async () => {
    server = http.createServer((req, res) => {
        if (req.url.startsWith('/__auth-test/')) {
            const endpoint = req.url.split('/').pop();
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            if (endpoint === 'csrf') {
                res.end(JSON.stringify({ csrfToken: 'fixture-csrf' }));
                return;
            }
            if (req.method === 'POST') {
                if (req.headers['x-csrf-token'] !== 'fixture-csrf') {
                    res.writeHead(403); res.end('{}'); return;
                }
                authWriteCount++;
            }
            if (endpoint === 'login') res.setHeader('Set-Cookie', 'primal-test-session=fixture; HttpOnly; SameSite=Strict; Path=/');
            if (endpoint === 'logout') {
                res.setHeader('Set-Cookie', 'primal-test-session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
                res.writeHead(204); res.end(); return;
            }
            const verified = endpoint === 'login' || (req.headers.cookie || '').includes('primal-test-session=fixture');
            res.writeHead(verified ? 200 : 401);
            res.end(JSON.stringify({ authenticated: verified, user: { username: 'browser-user', roles: ['ADMIN'] } }));
            return;
        }
        const rootDir = path.resolve(".");
        const safePath = path.normalize(req.url.split("?")[0]).replace(/^(\.\.[\/\\])+/, "");
        let filePath = path.join(rootDir, safePath);

        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
            filePath = path.join(filePath, "index.html");
        }

        if (!fs.existsSync(filePath)) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("404 Not Found");
            return;
        }

        const mime = getMimeType(filePath);
        res.writeHead(200, { "Content-Type": mime });
        fs.createReadStream(filePath).pipe(res);
    });

    await new Promise((resolve) => {
        server.listen(0, () => {
            port = server.address().port;
            resolve();
        });
    });
});

after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
});

describe("PrimalJS Cross-Browser E2E Engine Suite (Chromium, Firefox, Safari/WebKit, Microsoft Edge, Android Internet)", () => {
    const browserTargets = [
        { name: "Chromium", engine: "chromium" },
        { name: "Firefox", engine: "firefox" },
        { name: "Safari (WebKit)", engine: "webkit" },
        { name: "Microsoft Edge", engine: "chromium", channel: "msedge" },
        {
            name: "Android Internet Browser",
            engine: "chromium",
            device: {
                userAgent: "Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/21.0 Chrome/110.0.5481.154 Mobile Safari/537.36",
                viewport: { width: 360, height: 740 },
                deviceScaleFactor: 3,
                isMobile: true,
                hasTouch: true
            }
        }
    ];

    for (const target of browserTargets) {
        it(`runs full PrimalJS E2E app suite in ${target.name}`, async (t) => {
            if (!playwright || !playwright[target.engine]) {
                t.skip(`Playwright ${target.engine} engine not available.`);
                return;
            }

            let browser;
            try {
                const launchOptions = { headless: true };
                if (target.channel) launchOptions.channel = target.channel;
                browser = await playwright[target.engine].launch(launchOptions);
            } catch (err) {
                t.skip(`Skipping ${target.name} (Host missing browser binary or system dependencies: ${err.message.split("\n")[0]})`);
                return;
            }

            try {
                const contextOptions = target.device ? { ...target.device } : {};
                const context = await browser.newContext(contextOptions);
                const page = await context.newPage();

                // 1. Hello World Example (examples/hello)
                await page.goto(`http://localhost:${port}/examples/hello/index.html`, { waitUntil: "domcontentloaded" });
                const title = await page.title();
                assert.equal(title, "PrimalJS — Required First Example");
                const btn = page.locator(".btn");
                assert.equal((await btn.textContent()).trim(), "Count: 0");
                await btn.click();
                assert.equal((await btn.textContent()).trim(), "Count: 1");

                // 2. Reactive Todo App Example (examples/todo)
                await page.goto(`http://localhost:${port}/examples/todo/index.html`, { waitUntil: "domcontentloaded" });
                const initialTodoCount = await page.locator(".todo-item").count();
                await page.type(".input-text", `Cross-Browser ${target.name} Item`);
                await page.click("button[type='submit']");
                assert.equal(await page.locator(".todo-item").count(), initialTodoCount + 1);



                // 3. Dynamic Component Switcher Example (<Load>) (examples/render)
                await page.goto(`http://localhost:${port}/examples/render/index.html`, { waitUntil: "domcontentloaded" });
                const profileHeader = (await page.locator(".profile-view h3").textContent()).trim();
                assert.equal(profileHeader, "Profile Component");

                // 4. SPA Showcase App (examples/showcase) testing Router, Signals, SEO & <Wait>
                await page.goto(`http://localhost:${port}/examples/showcase/index.html`, { waitUntil: "domcontentloaded" });
                assert.equal(await page.title(), "Dashboard | PrimalJS Showcase");
                await page.click("a[href='/async']");
                await page.waitForTimeout(20);
                assert.equal(await page.title(), "Async Loader | PrimalJS Showcase");
                await page.waitForSelector(".async-result", { timeout: 2000 });
                assert.ok((await page.locator(".async-result h3").textContent()).includes("Data Resolved Successfully"));

                // 5. Session authentication: real browser cookie handling with isolated API fixtures.
                const writesBefore = authWriteCount;
                const authResult = await page.evaluate(async () => {
                    const { Auth } = await import('/dist/primal.min.js');
                    Auth.configure({ loginUrl: '/__auth-test/login', logoutUrl: '/__auth-test/logout',
                        sessionUrl: '/__auth-test/session', csrfUrl: '/__auth-test/csrf', sync: false });
                    try {
                        await Auth.restore();
                        const initial = Auth.status();
                        await Auth.login({ username: 'browser-user', password: 'fixture-password' });
                        const visibleCookie = document.cookie;
                        await Auth.restore();
                        const restored = Auth.hasRole('ADMIN');
                        const response = await Auth.fetch('/__auth-test/orders', { signal: new AbortController().signal });
                        await Auth.logout();
                        await Auth.restore();
                        return { initial, visibleCookie, restored, responseStatus: response.status, final: Auth.status() };
                    } finally { Auth.dispose(); }
                });
                assert.equal(authResult.initial, 'unauthenticated');
                assert.equal(authResult.visibleCookie.includes('primal-test-session'), false);
                assert.equal(authResult.restored, true);
                assert.equal(authResult.responseStatus, 200);
                assert.equal(authResult.final, 'unauthenticated');
                assert.equal(authWriteCount - writesBefore, 2);

                await context.close();
            } finally {
                await browser.close();
            }
        });
    }
});
