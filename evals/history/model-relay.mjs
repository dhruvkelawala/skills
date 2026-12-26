// sandbox-exec can restrict a port to localhost, but cannot name a remote host.
// Give each agent a one-run token. Only this process knows the real model credentials.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import https from "node:https";

export async function modelRelay(env) {
  const base = new URL(env.ANTHROPIC_BASE_URL || "https://api.anthropic.com");
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))) {
    throw new Error("The model endpoint must use HTTPS or local HTTP");
  }
  const token = randomUUID();
  const client = base.protocol === "https:" ? https : http;
  const server = http.createServer((req, res) => {
    if (req.headers["x-api-key"] !== token || req.method !== "POST" || !/^\/v1\/messages(?:\/count_tokens)?(?:\?.*)?$/.test(req.url)) {
      res.writeHead(403).end();
      return;
    }
    // Never trust the caller's Host, authorization, or URL authority. Do not follow redirects.
    const headers = { "content-type": "application/json" };
    for (const name of ["anthropic-version", "anthropic-beta", "user-agent", "x-app"]) {
      if (req.headers[name]) headers[name] = req.headers[name];
    }
    if (env.ANTHROPIC_AUTH_TOKEN) headers.authorization = `Bearer ${env.ANTHROPIC_AUTH_TOKEN}`;
    else if (env.ANTHROPIC_API_KEY) headers["x-api-key"] = env.ANTHROPIC_API_KEY;
    const path = base.pathname.replace(/\/$/, "") + req.url;
    const upstream = client.request(base, { method: "POST", path, headers }, (response) => {
      res.writeHead(response.statusCode, response.headers);
      response.on("error", () => res.destroy());
      response.pipe(res);
    });
    upstream.on("error", () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: token },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
