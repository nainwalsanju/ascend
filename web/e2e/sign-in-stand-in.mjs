// Stands in for Neon's sign-in while testing: whoever the cookie names is signed in. Never use it for anything else.
// node e2e/sign-in-stand-in.mjs, then start the app with NEON_AUTH_BASE_URL=http://localhost:3011
import { createServer } from "node:http";

createServer((req, res) => {
  const id = req.headers.cookie?.match(/__Secure-neon-auth\.session_token=([\w-]+)/)?.[1];
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  res.setHeader("content-type", "application/json");
  if (!req.url.startsWith("/get-session")) return res.writeHead(404).end("{}");
  res.end(JSON.stringify(id ? { session: { id: `s-${id}`, userId: id, token: id, expiresAt, createdAt: now, updatedAt: now }, user: { id, email: `${id}@example.com`, name: id, emailVerified: true, createdAt: now, updatedAt: now } } : null));
}).listen(3011, () => console.log("sign-in stand-in on 3011"));
