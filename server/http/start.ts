import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { LocalApi, staticFile } from "./api.js";
import { KeychainStore } from "../security/keychain.js";
import { EncryptedFileStore } from "../store/file-store.js";
import { PasswordVerifier } from "../security/password.js";
import { authenticatorDataDir } from "../store/location.js";
import { AuthenticatorService } from "../authenticator/service.js";
import { SessionManager } from "../authenticator/session.js";
import { McpGrants } from "../mcp/grants.js";
import { handleMcpHttp } from "../mcp/http.js";
import { McpHttpToken } from "../mcp/http-token.js";
import { createAuthenticatorMcpServer } from "../mcp/server.js";
import packageJson from "../../package.json" with { type: "json" };

export function resolvePort(value: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const raw = value ?? env.UME_AUTHENTICATOR_PORT ?? "60080";
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`Invalid UME_AUTHENTICATOR_PORT: ${raw}`);
  return port;
}

export async function startLocalServer(port?: number, clientRoot = join(process.cwd(), "dist/client")): Promise<{ server: Server; port: number; api: LocalApi }> {
  const dataDir = authenticatorDataDir();
  const key = new KeychainStore();
  const store = new EncryptedFileStore(join(dataDir, "store.enc"), await key.getOrCreateDataKey());
  const grants = new McpGrants(join(dataDir, "mcp-grants"));
  const credential = new McpHttpToken(join(dataDir, "mcp-http-token.sha256"));
  const api = new LocalApi(new AuthenticatorService(), new SessionManager(), new PasswordVerifier(join(dataDir, "password.json")), store, { grants, credential });
  const createMcpServer = () => createAuthenticatorMcpServer(grants, () => store.read(), packageJson.version);
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      if (req.url?.split("?", 1)[0] === "/mcp") {
        void handleMcpHttp(req, res, credential, createMcpServer);
      } else if (req.url?.startsWith("/api/")) {
        void api.handle(req, res);
      } else if (!staticFile(clientRoot, req, res)) {
        res.writeHead(404);
        res.end("Not found");
      }
    });
    const requestedPort = port === undefined ? resolvePort(undefined) : port;
    server.once("error", reject); server.listen(requestedPort, "127.0.0.1", () => { const address = server.address(); const actual = typeof address === "object" && address ? address.port : requestedPort; resolve({ server, port: actual, api }); });
  });
}
