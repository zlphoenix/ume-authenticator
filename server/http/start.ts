import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { LocalApi, staticFile } from "./api.js";
import { KeychainStore } from "../security/keychain.js";
import { EncryptedFileStore } from "../store/file-store.js";
import { PasswordVerifier } from "../security/password.js";
import { homedir } from "node:os";
import { AuthenticatorService } from "../authenticator/service.js";
import { SessionManager } from "../authenticator/session.js";

export function resolvePort(value: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const raw = value ?? env.UME_AUTHENTICATOR_PORT ?? "60080";
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`Invalid UME_AUTHENTICATOR_PORT: ${raw}`);
  return port;
}

export async function startLocalServer(port?: number, clientRoot = join(process.cwd(), "dist/client")): Promise<{ server: Server; port: number; api: LocalApi }> {
  const dataDir = join(homedir(), "Library/Application Support/ume-authenticator/v1");
  const key = new KeychainStore();
  const store = new EncryptedFileStore(join(dataDir, "store.enc"), await key.getOrCreateDataKey());
  const api = new LocalApi(new AuthenticatorService(), new SessionManager(), new PasswordVerifier(join(dataDir, "password.json")), store);
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => { if (req.url?.startsWith("/api/")) void api.handle(req, res); else if (!staticFile(clientRoot, req, res)) { res.writeHead(404); res.end("Not found"); } });
    const requestedPort = port === undefined ? resolvePort(undefined) : port;
    server.once("error", reject); server.listen(requestedPort, "127.0.0.1", () => { const address = server.address(); const actual = typeof address === "object" && address ? address.port : requestedPort; resolve({ server, port: actual, api }); });
  });
}
