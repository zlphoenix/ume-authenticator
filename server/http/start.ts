import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { LocalApi, staticFile } from "./api.js";
import { KeychainStore } from "../security/keychain.js";
import { EncryptedFileStore } from "../store/file-store.js";
import { PasswordVerifier } from "../security/password.js";
import { homedir } from "node:os";
import { AuthenticatorService } from "../authenticator/service.js";
import { SessionManager } from "../authenticator/session.js";

export async function startLocalServer(port = 0, clientRoot = join(process.cwd(), "dist/client")): Promise<{ server: Server; port: number; api: LocalApi }> {
  const dataDir = join(homedir(), "Library/Application Support/ume-authenticator/v1");
  const key = new KeychainStore();
  const store = new EncryptedFileStore(join(dataDir, "store.enc"), await key.getOrCreateDataKey());
  const loaded = await store.read();
  const api = new LocalApi(new AuthenticatorService(loaded), new SessionManager(), new PasswordVerifier(join(dataDir, "password.json")), store);
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => { if (req.url?.startsWith("/api/")) void api.handle(req, res); else if (!staticFile(clientRoot, req, res)) { res.writeHead(404); res.end("Not found"); } });
    server.once("error", reject); server.listen(port, "127.0.0.1", () => { const address = server.address(); const actual = typeof address === "object" && address ? address.port : port; resolve({ server, port: actual, api }); });
  });
}
