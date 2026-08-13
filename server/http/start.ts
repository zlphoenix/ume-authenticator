import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { LocalApi, staticFile } from "./api.js";

export function startLocalServer(port = 0, clientRoot = join(process.cwd(), "dist/client")): Promise<{ server: Server; port: number; api: LocalApi }> {
  const api = new LocalApi();
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => { if (req.url?.startsWith("/api/")) void api.handle(req, res); else if (!staticFile(clientRoot, req, res)) { res.writeHead(404); res.end("Not found"); } });
    server.once("error", reject); server.listen(port, "127.0.0.1", () => { const address = server.address(); const actual = typeof address === "object" && address ? address.port : port; resolve({ server, port: actual, api }); });
  });
}
