import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { McpHttpToken } from "./http-token.js";
import type { createAuthenticatorMcpServer } from "./server.js";

export async function handleMcpHttp(
  req: IncomingMessage,
  res: ServerResponse,
  credential: McpHttpToken,
  createMcpServer: () => ReturnType<typeof createAuthenticatorMcpServer>,
) {
  res.setHeader("Cache-Control", "no-store");
  const port = req.socket.localPort;
  const host = req.headers.host;
  const loopback = `127.0.0.1:${port}`;
  if (host !== loopback && host !== `localhost:${port}`) {
    return sendError(res, 403, "Host not allowed");
  }
  const origin = host === loopback ? `http://127.0.0.1:${port}` : `http://localhost:${port}`;
  if (req.headers.origin !== undefined && req.headers.origin !== origin) {
    return sendError(res, 403, "Origin not allowed");
  }

  try {
    if (!await credential.accepts(req.headers.authorization)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="ume-authenticator"');
      return sendError(res, 401, "Bearer token required");
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return sendError(res, 405, "Method not allowed");
    }

    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: 32_768,
    });
    res.once("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch {
    if (!res.headersSent) sendError(res, 500, "MCP request failed");
    else res.end();
  }
}

function sendError(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }));
}
