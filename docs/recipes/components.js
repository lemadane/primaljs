import { html, signal, computed, register, onDestroy } from "../../src/index.js";

// In an installed application, import these APIs from "@lemadane/primaljs".
export function RecipeGreeting({ name }) {
    return html`<p data-greeting>Hello ${name}</p>`;
}

export class RecipeCounter {
    constructor({ initial = 0 } = {}) {
        this.count = signal(initial);
    }
    render() {
        const doubled = computed(() => this.count.value * 2);
        return html`<section><button data-counter onclick=${() => this.count.value++}>Count: ${this.count}</button>
            <span data-doubled>Double: ${doubled}</span></section>`;
    }
}

/** Inject business behavior; this component owns only form state and cancellation. */
export function RecipeProfileForm({ save }) {
    const pending = signal(false);
    const error = signal("");
    const message = signal("");
    let alive = true;
    let request = null;
    onDestroy(() => { alive = false; request?.abort(); });
    const submit = async event => {
        event.preventDefault();
        if (!alive || pending.value) return;
        const form = event.currentTarget;
        const name = form.elements.namedItem("name").value.trim();
        error.value = "";
        message.value = "";
        if (!name) { error.value = "Enter a name."; return; }
        pending.value = true;
        request = new AbortController();
        try {
            await save({ name }, { signal: request.signal });
            if (alive) { form.reset(); message.value = "Saved."; }
        } catch (failure) {
            if (alive && failure?.name !== "AbortError") error.value = "Could not save. Please retry.";
        } finally {
            if (alive) pending.value = false;
            request = null;
        }
    };
    return html`<form data-profile-form onsubmit=${submit}>
        <label>Name <input name="name" required disabled=${pending} /></label>
        <button disabled=${pending}>Save</button>
        <p role="alert">${error}</p><p role="status">${message}</p>
    </form>`;
}

/** A child receives the signal, so its DOM updates without recreating components. */
export function RecipeComposition() {
    const name = signal("PrimalJS");
    return html`<section><RecipeGreeting name=${name} />
        <button data-rename onclick=${() => { name.value = "Agents"; }}>Change greeting</button>
        <RecipeCounter initial=${2} /></section>`;
}

register(RecipeGreeting, RecipeCounter, RecipeProfileForm, RecipeComposition);
