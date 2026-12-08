import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createAuthExampleServer } from "./server.js";

test("Auth example supports login, restore, roles, logout, expiration and offline recovery", async () => {
    const server = createAuthExampleServer();
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    let browser;
    try {
        browser = await chromium.launch({ headless: true });
        const context = await browser.newContext();
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.locator('[data-auth-status]').filter({ hasText: 'Signed out' }).waitFor();
        await page.locator('a[href="#/dashboard"]').click();
        await page.locator('[data-login-form]').waitFor();
        await page.locator('[name=username]').fill('reader');
        await page.locator('[name=password]').fill('wrong');
        await page.locator('[data-login-form] button').click();
        await page.locator('[data-login-form] [role=alert]').filter({ hasText: 'Sign-in failed' }).waitFor();
        assert.equal(await page.locator('[name=password]').inputValue(), '');
        await page.locator('[name=password]').fill('primal-demo');
        await page.locator('[data-login-form] button').click();
        await page.locator('[data-orders]').filter({ hasText: '1 orders' }).waitFor();
        assert.equal(await page.locator('a[href="#/admin"]').isVisible(), false);
        await page.reload();
        await page.locator('[data-orders]').filter({ hasText: '1 orders' }).waitFor();
        assert.equal(await page.evaluate(() => document.cookie.includes('primal-demo')), false);
        await page.evaluate(() => { location.hash = '/admin'; });
        await page.getByRole('heading', { name: 'Access denied' }).waitFor();
        await page.locator('[data-logout]').click();
        await page.locator('[data-login-form]').waitFor();
        await page.locator('[name=username]').fill('admin');
        await page.locator('[name=password]').fill('primal-demo');
        await page.locator('[data-login-form] button').click();
        await page.locator('[data-orders]').filter({ hasText: '1 orders' }).waitFor();
        await page.locator('a[href="#/admin"]').click();
        await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
        await context.setOffline(true);
        await page.getByRole('heading', { name: 'Offline', exact: true }).waitFor();
        assert.match(await page.locator('[data-auth-status]').textContent(), /not verified/);
        await context.setOffline(false);
        await page.locator('[data-auth-status]').filter({ hasText: 'Signed in.' }).waitFor();
        await page.getByRole('button', { name: 'Recheck session' }).click();
        await page.locator('[data-orders]').filter({ hasText: '1 orders' }).waitFor();
        await page.evaluate(async () => {
            const { Auth } = await import('/src/index.js');
            await Auth.fetch('/api/demo/expire', { method: 'POST' });
            await Auth.fetch('/api/orders');
        });
        await page.locator('[data-login-form]').waitFor();
        assert.deepEqual(errors, []);
    } finally {
        await browser?.close();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
});
