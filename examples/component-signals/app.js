import { html, signal, computed, register, mount } from "../../primal.js";

function FunctionCounter() {
    const count = signal(0);
    const doubled = computed(() => count.value * 2);

    return html`
        <section aria-labelledby="function-title">
            <h2 id="function-title">Function component</h2>
            <p>Count: <strong data-count>${count}</strong></p>
            <p>Doubled: <span data-doubled>${doubled}</span></p>
            <div>
                <button onclick=${() => count.value--}>Decrease</button>
                <button onclick=${() => count.value++}>Increase</button>
                <button onclick=${() => { count.value = 0; }}>Reset</button>
            </div>
        </section>
    `;
}

class ClassCounter {
    constructor() {
        this.count = signal(0);
        this.doubled = computed(() => this.count.value * 2);
    }

    render() {
        // Arrow callbacks keep `this` bound to this component instance.
        return html`
            <section aria-labelledby="class-title">
                <h2 id="class-title">Class component</h2>
                <p>Count: <strong data-count>${this.count}</strong></p>
                <p>Doubled: <span data-doubled>${this.doubled}</span></p>
                <div>
                    <button onclick=${() => this.count.value--}>Decrease</button>
                    <button onclick=${() => this.count.value++}>Increase</button>
                    <button onclick=${() => { this.count.value = 0; }}>Reset</button>
                </div>
            </section>
        `;
    }
}

register(FunctionCounter, ClassCounter);

function App() {
    return html`
        <main>
            <h1>Two component styles, the same signals</h1>
            <p>Each counter has independent state. Its doubled value updates automatically.</p>
            <div class="counters">
                <FunctionCounter />
                <ClassCounter />
            </div>
            <p>Signals update the text directly. The function and class render method run once per mount.</p>
        </main>
    `;
}

mount(App, "#app");
