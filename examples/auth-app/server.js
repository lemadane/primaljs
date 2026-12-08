// Local development/test fixture ONLY. Fixed demo credentials and process-local
// sessions deliberately do not constitute a production authentication backend.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const token = () => randomBytes(24).toString("hex");

export function createAuthExampleServer() {
    const sessions = new Map();
    return http.createServer(async (req, res) => {
        const origin = `http://127.0.0.1:${req.socket.localPort}`;
        const send = (status, body) => {
            res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
            res.end(body === undefined ? undefined : JSON.stringify(body));
        };
        try {
            if (req.headers.host !== new URL(origin).host) { send(403, { error: "Use the printed loopback URL." }); return; }
            const url = new URL(req.url, origin);
            if (url.pathname.startsWith("/api/")) {
                const now = Date.now();
                for (const [key, value] of sessions) if (value.expires <= now) sessions.delete(key);
                const id = /(?:^|;\s*)primal-demo=([^;]+)/.exec(req.headers.cookie || "")?.[1];
                let session = sessions.get(id);
                const issue = user => {
                    const nextId = token();
                    session = { csrf: token(), user, expires: now + 15 * 60 * 1000 };
                    sessions.set(nextId, session);
                    // HTTP loopback fixture; real deployments need HTTPS and Secure.
                    res.setHeader("Set-Cookie", `primal-demo=${nextId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=900`);
                };
                if (req.method === "GET" && url.pathname === "/api/auth/csrf") {
                    if (!session) issue(null);
                    send(200, { csrfToken: session.csrf }); return;
                }
                if (req.method === "POST") {
                    if (req.headers.origin && req.headers.origin !== origin) { send(403, { error: "Origin rejected" }); return; }
                    if (!session || req.headers["x-csrf-token"] !== session.csrf) { send(403, { error: "CSRF rejected" }); return; }
                    if (url.pathname === "/api/auth/login") {
                        if (!req.headers["content-type"]?.startsWith("application/json")) { send(415, { error: "JSON required" }); return; }
                        const chunks = [];
                        let size = 0;
                        for await (const chunk of req) {
                            size += chunk.length;
                            if (size > 8192) { send(413, { error: "Request too large" }); return; }
                            chunks.push(chunk);
                        }
                        let credentials;
                        try { credentials = JSON.parse(Buffer.concat(chunks).toString()); }
                        catch (_) { send(400, { error: "Invalid JSON" }); return; }
                        if (!["admin", "reader"].includes(credentials?.username) || credentials.password !== "primal-demo") {
                            send(401, { error: "Sign-in failed" }); return;
                        }
                        const user = { id: credentials.username, username: credentials.username, roles: credentials.username === "admin" ? ["ADMIN"] : ["USER"] };
                        credentials = null;
                        sessions.delete(id);
                        issue(user);
                        send(200, { authenticated: true, user }); return;
                    }
                    if (url.pathname === "/api/auth/logout") {
                        sessions.delete(id);
                        res.setHeader("Set-Cookie", "primal-demo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
                        send(204); return;
                    }
                    // Explicit development action: revoke server-side, leaving a stale browser cookie.
                    if (url.pathname === "/api/demo/expire") {
                        sessions.delete(id); send(204); return;
                    }
                }
                if (!session?.user) { send(401, { error: "Unauthenticated" }); return; }
                if (req.method === "GET" && url.pathname === "/api/auth/session") {
                    send(200, { authenticated: true, user: session.user }); return;
                }
                if (req.method === "GET" && url.pathname === "/api/orders") {
                    send(200, [{ id: "demo-1", description: "Example order" }]); return;
                }
                if (req.method === "GET" && url.pathname === "/api/admin") {
                    send(session.user.roles.includes("ADMIN") ? 200 : 403, { allowed: session.user.roles.includes("ADMIN") }); return;
                }
                send(404, { error: "Unknown fixture endpoint" }); return;
            }
            if (!["GET", "HEAD"].includes(req.method)) { send(405); return; }
            const pathname = decodeURIComponent(url.pathname === "/" ? "/examples/auth-app/index.html" : url.pathname);
            const filename = path.resolve(root, "." + pathname);
            const relative = path.relative(root, filename).split(path.sep).join("/");
            const allowed = ["src/", "docs/recipes/", "examples/auth-app/"].some(prefix => relative.startsWith(prefix));
            const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(filename)];
            if (!allowed || !mime || relative.endsWith("server.js") || relative.endsWith(".test.js")) { send(404); return; }
            const content = await readFile(filename);
            res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
            res.end(req.method === "HEAD" ? undefined : content);
        } catch (_) {
            if (!res.headersSent) send(404, { error: "Fixture request failed" });
            else res.end();
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const server = createAuthExampleServer();
    server.listen(Number(process.env.PORT || 4173), "127.0.0.1", () => {
        console.log(`PrimalJS Auth development fixture: http://127.0.0.1:${server.address().port}`);
    });
}
