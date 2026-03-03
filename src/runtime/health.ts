import http from "node:http";
import { HealthStatus } from "../types.js";

export function startHealthServer(port: number, status: HealthStatus): http.Server {
  const server = http.createServer((req, res) => {
    if (!req.url || req.url !== "/healthz") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not_found" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, ...status }));
  });
  server.listen(port);
  return server;
}
