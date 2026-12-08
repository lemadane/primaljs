import "../../test/setup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Auth, mount } from "../../src/index.js";
import { RecipeComposition, RecipeProfileForm } from "./components.js";
import { RecipeLoginForm, RecipeAccount, RecipeAuthStatus, RecipeOrders } from "./auth.js";

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const originalFetch = globalThis.fetch;
const handles = [];
const render = component => { const handle = mount(component, "#app"); handles.push(handle); return handle; };
const verified = () => Response.json({ authenticated: true, user: { username: "reader", roles: ["USER"] } });
function configure() { Auth.configure({ csrfUrl: null, sync: false }); globalThis.fetch = async () => verified(); }
function submit(form) { form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); }
afterEach(() => { for (const handle of handles.splice(0)) handle.dispose(); Auth.dispose(); globalThis.fetch = originalFetch; });

test("composition passes reactive props and class state updates the same DOM nodes", () => {
    render(RecipeComposition);
    const greeting = document.querySelector("[data-greeting]");
    const counter = document.querySelector("[data-counter]");
    document.querySelector("[data-rename]").click(); counter.click();
    assert.equal(greeting.textContent, "Hello Agents");
    assert.equal(counter.textContent, "Count: 3");
    assert.equal(document.querySelector("[data-doubled]").textContent, "Double: 6");
    assert.equal(document.querySelector("[data-counter]"), counter);
});
test("form validates input, prevents duplicates, shows errors, and allows retry", async () => {
    let calls = 0; let reject;
    render(() => RecipeProfileForm({ save: () => { calls++; return calls === 1 ? new Promise((_, r) => { reject = r; }) : Promise.resolve(); } }));
    const form = document.querySelector("form");
    form.elements.name.value = "  "; submit(form);
    assert.equal(calls, 0); assert.equal(form.querySelector('[role="alert"]').textContent, "Enter a name.");
    form.elements.name.value = "New name"; submit(form); submit(form);
    assert.equal(calls, 1); assert.equal(form.querySelector("button").disabled, true);
    reject(new Error("sensitive backend detail")); await tick();
    assert.equal(form.elements.name.value, "New name");
    assert.equal(form.querySelector('[role="alert"]').textContent, "Could not save. Please retry.");
    submit(form); await tick(); assert.equal(form.elements.name.value, "");
    assert.equal(form.querySelector('[role="status"]').textContent, "Saved.");
});
test("form disposal cancels work and ignores late completion", async () => {
    let resolve, requestSignal;
    const handle = render(() => RecipeProfileForm({ save: (_, options) => { requestSignal = options.signal; return new Promise(r => { resolve = r; }); } }));
    const form = document.querySelector("form"); form.elements.name.value = "Keep"; submit(form);
    handle.dispose(); assert.equal(requestSignal.aborted, true);
    resolve(); await tick(); assert.equal(form.elements.name.value, "Keep");
});
test("login clears passwords, handles failure and consumes a safe return destination", async () => {
    configure();
    globalThis.fetch = async () => new Response(null, { status: 401 });
    await Auth.restore(); await Auth.guard({ authenticated: true })({ path: "/orders", query: new URLSearchParams("page=2") });
    let destination;
    render(() => RecipeLoginForm({ onSuccess: path => { destination = path; } }));
    const form = document.querySelector("form"); form.elements.username.value = "reader";
    form.elements.password.value = "bad"; submit(form);
    assert.equal(form.elements.password.value, ""); await tick();
    assert.equal(destination, undefined); assert.equal(form.querySelector('[role="alert"]').textContent, "Sign-in failed.");
    globalThis.fetch = async () => verified(); form.elements.password.value = "good"; submit(form); await tick();
    assert.equal(destination, "/orders?page=2");
});
test("late login completion cannot navigate after component disposal", async () => {
    configure(); let resolve, navigated = false;
    globalThis.fetch = () => new Promise(r => { resolve = r; });
    const handle = render(() => RecipeLoginForm({ onSuccess: () => { navigated = true; } }));
    const form = document.querySelector("form"); form.elements.username.value = "reader"; form.elements.password.value = "pass";
    submit(form); await tick(); handle.dispose(); resolve(verified()); await tick(); assert.equal(navigated, false);
});
test("logout failure keeps retry available and never reports successful logout", async () => {
    configure(); await Auth.restore(); let completed = 0;
    render(() => RecipeAccount({ onSignedOut: () => { completed++; } }));
    globalThis.fetch = async () => { throw new TypeError("network"); };
    const button = document.querySelector("[data-logout]"); button.click(); await tick();
    assert.equal(completed, 0); assert.equal(button.hidden, false);
    assert.match(document.querySelector('[role="alert"]').textContent, /not confirmed/);
    globalThis.fetch = async () => new Response(null, { status: 204 }); button.click(); await tick(); assert.equal(completed, 1);
});
test("status subscription updates for offline and stops updating on disposal", async () => {
    configure(); const handle = render(RecipeAuthStatus); const status = document.querySelector("[data-auth-status]");
    await Auth.restore(); assert.equal(status.textContent, "Signed in.");
    window.dispatchEvent(new Event("offline")); assert.match(status.textContent, /not verified/);
    handle.dispose(); const text = status.textContent; await Auth.restore(); assert.equal(status.textContent, text);
});
test("orders handles forbidden responses without logout and cancels on disposal", async () => {
    configure(); await Auth.restore(); globalThis.fetch = async () => new Response(null, { status: 403 });
    const first = render(RecipeOrders); await tick();
    assert.match(document.querySelector('[role="alert"]').textContent, /permission/); assert.equal(Auth.isAuthenticated(), true);
    first.dispose(); let request;
    globalThis.fetch = input => { request = input; return new Promise((_, reject) => input.signal.addEventListener("abort", () => reject(input.signal.reason))); };
    const second = render(RecipeOrders); await tick(); second.dispose(); await tick(); assert.equal(request.signal.aborted, true);
});
