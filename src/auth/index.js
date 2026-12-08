import { signal, untrack } from "../signal.js";
import { getCurrentContext } from "../lifecycle.js";

/** Safe, same-origin application paths only; never accepts absolute URLs. */
function authSafePath(value) {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\s\u0000-\u001f\u007f]/.test(value)) return null;
    try {
        const decoded = decodeURIComponent(value);
        if (decoded.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(decoded)) return null;
        const url = new URL(value, "https://primal.invalid");
        return url.origin === "https://primal.invalid" ? url.pathname + url.search + url.hash : null;
    } catch (_) { return null; }
}

/** Errors deliberately omit backend bodies, credentials, and request URLs. */
export class AuthError extends Error {
    constructor(code, status = 0) {
        super(`PrimalJS Auth: ${code}`);
        this.name = "AuthError";
        this.code = code;
        this.status = status;
    }
}

function createAuthModule() {
    let config = null;
    let stateSignal = null;
    const initial = Object.freeze({ status: "uninitialized", user: null, error: null });
    const subscribers = new Set();
    const controllers = new Set();
    let epoch = 0;
    let csrfVersion = 0;
    let csrfToken = null;
    let csrfPending = null;
    let restoration = null;
    let mutation = null;
    let channel = null;
    let stopMonitor = null;
    let returnTo = null;
    const read = () => stateSignal ? stateSignal.value : initial;
    const snapshot = () => untrack(read);
    function emit(status, user = null, error = null) {
        const next = Object.freeze({ status, user, error });
        if (!stateSignal) stateSignal = signal(initial);
        stateSignal.value = next;
        for (const callback of [...subscribers]) {
            // A consumer must not change the result of a completed server operation.
            try { callback(next); } catch (_) {}
        }
    }
    function requireConfig() {
        if (!config) throw new AuthError("not-configured");
        return config;
    }
    function invalidateCsrf() {
        csrfVersion++;
        csrfToken = null;
        csrfPending = null;
    }
    function announce(type) {
        try { channel?.postMessage({ type }); } catch (_) {}
    }
    function expire(broadcast = true) {
        if (snapshot().status === "unauthenticated") return;
        epoch++;
        invalidateCsrf();
        emit("unauthenticated");
        if (broadcast) announce("expired");
    }
    function destination(input) {
        const cfg = requireConfig();
        const url = new URL(input instanceof Request ? input.url : input, cfg.baseUrl);
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || !cfg.origins.has(url.origin)) {
            throw new AuthError("untrusted-origin");
        }
        return url.href;
    }
    function checkCurrent(version) {
        if (!config || version !== epoch) throw new DOMException("Authentication operation superseded", "AbortError");
    }
    function fail(error, version) {
        if (version !== epoch || !config || error.name === "AbortError") return;
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        emit(offline ? "offline" : "error", null, Object.freeze({ code: error.code || "network", status: error.status || 0 }));
    }
    async function transport(input, options = {}, consume = null) {
        const cfg = requireConfig();
        const url = destination(input);
        const controller = new AbortController();
        const externalSignal = options.signal || (input instanceof Request ? input.signal : null);
        controllers.add(controller);
        try {
            const request = new Request(input instanceof Request ? input : url, {
                ...options,
                credentials: options.credentials || cfg.credentials,
                cache: "no-store",
                redirect: "error",
                signal: externalSignal ? AbortSignal.any([externalSignal, controller.signal]) : controller.signal
            });
            const response = await globalThis.fetch(request);
            return consume ? await consume(response) : response;
        } finally {
            controllers.delete(controller);
        }
    }
    async function csrf() {
        const cfg = requireConfig();
        if (!cfg.csrfUrl) return null;
        if (csrfToken) return csrfToken;
        if (csrfPending) return csrfPending;
        const version = csrfVersion;
        const pending = (async () => {
            const token = await transport(cfg.csrfUrl, {}, async response => {
                if (!response.ok) throw new AuthError("csrf", response.status);
                return cfg.extractCsrf(response);
            });
            if (version !== csrfVersion || !config) throw new DOMException("CSRF operation superseded", "AbortError");
            if (typeof token !== "string" || !token || /[\r\n]/.test(token)) throw new AuthError("invalid-csrf");
            csrfToken = token;
            return token;
        })();
        csrfPending = pending;
        try { return await pending; }
        finally { if (csrfPending === pending) csrfPending = null; }
    }
    async function request(input, options = {}, consume = null) {
        destination(input); // Reject before requesting a token or touching the body.
        const version = epoch;
        const method = (options.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        const headers = new Headers(options.headers || (input instanceof Request ? input.headers : undefined));
        if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
            const token = await csrf();
            checkCurrent(version);
            if (token) headers.set(config.csrfHeader, token);
        }
        if (options.signal?.aborted) throw options.signal.reason;
        return transport(input, { ...options, headers }, consume);
    }
    async function accept(response, version) {
        const mapped = await config.mapSession(response);
        checkCurrent(version);
        invalidateCsrf();
        if (mapped?.authenticated !== true) {
            emit("unauthenticated");
            return null;
        }
        if (!mapped.user || typeof mapped.user !== "object") throw new AuthError("invalid-session");
        // Explicit public-profile allowlist: never spread arbitrary backend data.
        const profile = {};
        for (const field of ["id", "username", "name", "email", "avatarUrl"]) {
            if (["string", "number"].includes(typeof mapped.user[field])) profile[field] = mapped.user[field];
        }
        profile.roles = Object.freeze(Array.isArray(mapped.user.roles) ? mapped.user.roles.filter(role => typeof role === "string") : []);
        const user = Object.freeze(profile);
        emit("authenticated", user);
        return user;
    }
    function sessionOperation(kind, data) {
        requireConfig();
        if (mutation) return Promise.reject(new AuthError("operation-in-progress"));
        const version = ++epoch;
        restoration = null;
        invalidateCsrf();
        const body = kind === "login" ? JSON.stringify(data) : undefined;
        data = null;
        const previous = snapshot();
        emit("checking");
        const pending = (async () => {
            try {
                return await request(kind === "login" ? config.loginUrl : config.logoutUrl, {
                    method: "POST",
                    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body })
                }, async response => {
                    checkCurrent(version);
                    if (kind === "logout" && (response.ok || response.status === 401)) {
                        expire(false);
                        announce("logout");
                        return null;
                    }
                    if (response.status === 401) {
                        expire(false);
                        throw new AuthError("unauthenticated", 401);
                    }
                    if (!response.ok) throw new AuthError(response.status === 403 ? "forbidden" : "http", response.status);
                    const user = await accept(response, version);
                    announce("login");
                    return user;
                });
            } catch (error) {
                if (error.name === "AbortError" && version === epoch) emit(previous.status, previous.user, previous.error);
                else if (error.status === 403 && version === epoch) {
                    invalidateCsrf();
                    emit(previous.status, previous.user, Object.freeze({ code: "forbidden", status: 403 }));
                } else fail(error, version);
                throw error;
            }
        })();
        mutation = pending;
        pending.finally(() => { if (mutation === pending) mutation = null; }).catch(() => {});
        return pending;
    }
    const api = {
        /** Configure explicitly. No network request is made until restore/login/fetch. */
        configure(options = {}) {
            const baseUrl = options.baseUrl || globalThis.window?.location.href;
            if (!baseUrl) throw new AuthError("base-url-required");
            const base = new URL(baseUrl);
            const browserOrigin = globalThis.window?.location.origin || base.origin;
            const cfg = {
                loginUrl: "/api/auth/login", logoutUrl: "/api/auth/logout", sessionUrl: "/api/auth/session",
                csrfUrl: "/api/auth/csrf", csrfHeader: "X-CSRF-Token", credentials: "same-origin",
                loginPage: "/login", forbiddenPage: null, guestPage: "/", offlinePage: null, sync: true,
                mapSession: response => response.json(), extractCsrf: async response => (await response.json()).csrfToken,
                ...options, baseUrl: base.href,
                origins: new Set([browserOrigin, ...(options.trustedOrigins || []).map(origin => new URL(origin).origin)])
            };
            if (!["same-origin", "include", "omit"].includes(cfg.credentials)) throw new AuthError("invalid-credentials-policy");
            for (const key of ["loginPage", "forbiddenPage", "guestPage", "offlinePage"]) {
                if (cfg[key] !== null && !authSafePath(cfg[key])) throw new AuthError("unsafe-redirect");
            }
            // Validate all endpoints atomically before disposing a working configuration.
            for (const key of ["loginUrl", "logoutUrl", "sessionUrl", "csrfUrl"]) {
                if (key === "csrfUrl" && cfg[key] === null) continue;
                const url = new URL(cfg[key], cfg.baseUrl);
                if (!/^https?:$/.test(url.protocol) || url.username || url.password || !cfg.origins.has(url.origin)) throw new AuthError("untrusted-origin");
            }
            new Headers({ [cfg.csrfHeader]: "validation" });
            api.dispose();
            config = cfg;
            if (!stateSignal) stateSignal = signal(initial);
            if (typeof window !== "undefined") {
                const online = () => { api.restore().catch(() => {}); };
                const offline = () => { epoch++; restoration = null; invalidateCsrf(); emit("offline"); };
                window.addEventListener("online", online);
                window.addEventListener("offline", offline);
                stopMonitor = () => {
                    window.removeEventListener("online", online);
                    window.removeEventListener("offline", offline);
                };
                if (cfg.sync && typeof window.BroadcastChannel === "function") {
                    try {
                        channel = new window.BroadcastChannel(cfg.channelName || `primal-auth:${new URL(cfg.sessionUrl, cfg.baseUrl).href}`);
                        channel.onmessage = event => {
                            if (!["login", "logout", "expired"].includes(event.data?.type)) return;
                            epoch++;
                            invalidateCsrf();
                            restoration = null;
                            emit("checking");
                            api.restore().catch(() => {});
                        };
                    } catch (_) { channel = null; }
                }
            }
            return api;
        },
        login(data) { return sessionOperation("login", data); },
        logout() { return sessionOperation("logout"); },
        restore() {
            requireConfig();
            if (mutation) return mutation.then(() => api.restore(), () => api.restore());
            if (restoration) return restoration;
            const version = epoch;
            const previous = snapshot();
            emit("checking");
            const pending = (async () => {
                try {
                    return await transport(config.sessionUrl, {}, async response => {
                        checkCurrent(version);
                        if (response.status === 401) { expire(previous.status === "authenticated"); return null; }
                        if (!response.ok) throw new AuthError(response.status === 403 ? "forbidden" : "http", response.status);
                        return await accept(response, version);
                    });
                } catch (error) {
                    if (error.name === "AbortError" && version === epoch) emit(previous.status, previous.user, previous.error);
                    else if (error.status === 403 && version === epoch) {
                        invalidateCsrf();
                        emit(previous.status, previous.user, Object.freeze({ code: "forbidden", status: 403 }));
                    } else fail(error, version);
                    throw error;
                }
            })();
            restoration = pending;
            pending.finally(() => { if (restoration === pending) restoration = null; }).catch(() => {});
            return pending;
        },
        status() { return read().status; },
        user() { return read().user; },
        isAuthenticated() { return read().status === "authenticated"; },
        hasRole(role) { return api.isAuthenticated() && api.user().roles.includes(role); },
        hasAnyRole(roles) { return roles.some(role => api.hasRole(role)); },
        hasAllRoles(roles) { return api.isAuthenticated() && roles.every(role => api.hasRole(role)); },
        subscribe(callback) {
            subscribers.add(callback);
            const unsubscribe = () => subscribers.delete(callback);
            getCurrentContext()?.addDestroyHook(unsubscribe);
            try { callback(snapshot()); } catch (_) {}
            return unsubscribe;
        },
        async fetch(input, options = {}) {
            const version = epoch;
            try {
                const response = await request(input, options);
                if (version === epoch && response.status === 401) expire();
                if (version === epoch && response.status === 403) invalidateCsrf();
                return response;
            } catch (error) {
                const cancelled = options.signal?.aborted || (input instanceof Request && input.signal.aborted);
                if (!cancelled && version === epoch && error.status === 401) expire();
                else if (!cancelled && !(error instanceof AuthError)) fail(error, version);
                throw error;
            }
        },
        /** Compatible with existing beforeEnter guards and declarative router rules. */
        guard(rules = {}) {
            return async route => {
                const cfg = requireConfig();
                if (!["authenticated", "unauthenticated", "offline"].includes(api.status())) {
                    try { await api.restore(); } catch (_) {}
                }
                if (api.status() === "offline") {
                    const offlineTarget = authSafePath(cfg.offlinePage);
                    return offlineTarget && offlineTarget.split(/[?#]/)[0] !== route.path ? offlineTarget : false;
                }
                if (["error", "checking", "uninitialized"].includes(api.status())) return false;
                const current = route.path + (route.query?.toString() ? `?${route.query}` : "") + (route.hash || "");
                let target = null;
                if (!api.isAuthenticated() && (rules.authenticated || rules.roles?.length)) {
                    returnTo = authSafePath(current);
                    target = rules.unauthorizedRedirect ?? cfg.loginPage;
                } else if (api.isAuthenticated() && rules.guestOnly) {
                    target = rules.guestRedirect ?? cfg.guestPage;
                } else if (rules.roles?.length && !api.hasAnyRole(rules.roles)) {
                    target = rules.forbiddenRedirect ?? cfg.forbiddenPage;
                } else return true;
                target = authSafePath(target);
                return target && target !== current && target.split(/[?#]/)[0] !== route.path ? target : false;
            };
        },
        /** Consume a validated in-memory return path after successful login. */
        takeReturnTo(fallback = "/") {
            const target = returnTo || authSafePath(fallback) || "/";
            returnTo = null;
            return target === config?.loginPage ? "/" : target;
        },
        /** Aborts requests and releases listeners/subscriptions; does not log out the server. */
        dispose() {
            epoch++;
            invalidateCsrf();
            config = null;
            restoration = null;
            mutation = null;
            returnTo = null;
            stopMonitor?.();
            stopMonitor = null;
            if (channel) { channel.onmessage = null; channel.close(); channel = null; }
            for (const controller of controllers) controller.abort();
            controllers.clear();
            subscribers.clear();
            if (stateSignal) stateSignal.value = initial;
        }
    };
    return Object.freeze(api);
}

/** Optional singleton. Importing does not initialize authentication or browser resources. */
export const Auth = /* @__PURE__ */ createAuthModule();
