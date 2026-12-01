/**
 * Detects class components, including inherited render methods and native classes
 * whose render method is an instance field.
 * @param {Function} component
 * @returns {boolean}
 */
export function isClassComponent(component) {
    return typeof component === "function" && (
        typeof component.prototype?.render === "function" ||
        /^class\s/.test(Function.prototype.toString.call(component))
    );
}

/**
 * Executes a component within the caller's active ownership/lifecycle context.
 * Classes receive props in their constructor and render once per mount.
 * @param {Function} component
 * @param {any} props
 * @returns {any}
 */
export function renderComponent(component, props) {
    if (!isClassComponent(component)) return component(props);

    const instance = new component(props);
    if (typeof instance.render !== "function") {
        throw new TypeError(`Class component ${component.name || "Anonymous"} must define a render() method.`);
    }
    return instance.render();
}
