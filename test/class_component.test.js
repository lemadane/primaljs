import './setup.js';
import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { html, signal, register, clearRegistry, mount, unmount, hydrate, onMount, onDestroy, createRouter, lazy, useRoute } from '../primal.js';

afterEach(() => { unmount('#app'); clearRegistry(); });

it('mounts independent class instances with owned signals, hooks and one render', () => {
    const instances = [];
    let renders = 0, mounts = 0, destroys = 0;
    class Counter {
        constructor(props) {
            this.props = props;
            this.count = signal(0);
            instances.push(this);
            onMount(() => mounts++);
            onDestroy(() => destroys++);
        }
        render() {
            renders++;
            return html`<button onclick=${() => this.count.value++}>${this.props.children}: ${this.count}</button>`;
        }
    }
    function Label() { return html`<span>Count</span>`; }
    register(Counter, Label);
    mount(() => html`<Counter><Label /></Counter><Counter>Other</Counter>`, '#app');
    const buttons = document.querySelectorAll('button');
    buttons[0].click();
    assert.equal(buttons[0].textContent, 'Count: 1');
    assert.equal(buttons[1].textContent, 'Other: 0');
    assert.equal(instances.length, 2);
    assert.equal(renders, 2);
    assert.equal(mounts, 2);
    unmount('#app');
    assert.equal(destroys, 2);
});

it('supports inherited render and instance render fields at roots and hydration', () => {
    class Base {
        constructor(props) { this.props = props; }
        render() { return html`<p>${this.props.name}</p>`; }
    }
    class Child extends Base {}
    mount(Child, '#app', {}, { name: 'mounted' });
    assert.equal(document.querySelector('p').textContent, 'mounted');
    unmount('#app');
    document.querySelector('#app').innerHTML = '<p>hydrated</p>';
    const existing = document.querySelector('p');
    class Field {
        render = () => html`<p>hydrated</p>`;
    }
    hydrate(Field, '#app');
    assert.equal(document.querySelector('p'), existing);
});

it('switches between class and function components and preserves kept instances', () => {
    let constructed = 0, destroyed = 0;
    class Counter {
        constructor() {
            constructed++;
            this.count = signal(0);
            onDestroy(() => destroyed++);
        }
        render() { return html`<button onclick=${() => this.count.value++}>${this.count}</button>`; }
    }
    function Other() { return html`<p>Other</p>`; }
    const selected = signal(Counter);
    mount(() => html`<Keep><Load component=${selected} /></Keep>`, '#app');
    const button = document.querySelector('button');
    button.click();
    selected.value = Other;
    assert.equal(document.querySelector('p').textContent, 'Other');
    selected.value = Counter;
    assert.equal(document.querySelector('button'), button);
    assert.equal(button.textContent, '1');
    assert.equal(constructed, 1);
    assert.equal(destroyed, 0);
    unmount('#app');
    assert.equal(destroyed, 1);
});

it('supports ordinary and lazy class routes', async () => {
    let renders = 0;
    class Page {
        render() { renders++; return html`<p>${useRoute().params.id}</p>`; }
    }
    const router = createRouter({ routes: [
        { path: '/class/:id', component: Page },
        { path: '/lazy/:id', component: lazy(async () => ({ default: Page })) }
    ] });
    try {
        mount(() => router.RouterView(), '#app');
        await router.resolveRoute('/class/1');
        assert.equal(document.querySelector('p').textContent, '1');
        await router.resolveRoute('/lazy/2');
        assert.equal(document.querySelector('p').textContent, '2');
        assert.equal(renders, 2);
    } finally { router.destroy(); }
});

it('renders cached lazy classes and releases hooks when class rendering fails', async () => {
    class Page { render() { return html`<p>cached</p>`; } }
    const Lazy = lazy(async () => ({ default: Page }));
    await Lazy.resolve();
    mount(Lazy, '#app');
    assert.equal(document.querySelector('p').textContent, 'cached');
    let cleaned = 0;
    class Broken {
        constructor() { onDestroy(() => cleaned++); }
        render() { throw new Error('render failed'); }
    }
    assert.throws(() => mount(Broken, '#app'), /render failed/);
    assert.equal(cleaned, 1);
    assert.equal(document.querySelector('#app')._primalCtx, undefined);
    assert.throws(() => mount(class Missing {}, '#app'), /must define a render/);
});
