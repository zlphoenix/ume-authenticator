import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { OtpEntry } from "../../src/shared/types.js";
import { AuthenticatorService } from "../authenticator/service.js";
import { SessionManager } from "../authenticator/session.js";
import { parseImportText } from "../otp/parse.js";
import type { EncryptedFileStore } from "../store/file-store.js";
import { PasswordVerifier } from "../security/password.js";

const jsonHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; connect-src 'self'" };
function send(res: ServerResponse, status: number, body: unknown) { res.writeHead(status, jsonHeaders); res.end(JSON.stringify(body)); }
async function body(req: IncomingMessage): Promise<any> { let text = ""; for await (const chunk of req) { text += chunk.toString(); if (text.length > 256_000) throw new Error("body_too_large"); } return text ? JSON.parse(text) : {}; }
function token(req: IncomingMessage) { const value = req.headers.authorization; return value?.startsWith("Bearer ") ? value.slice(7) : undefined; }

export class LocalApi {
  constructor(private readonly service = new AuthenticatorService(), private readonly sessions = new SessionManager(), private readonly passwordVerifier = new PasswordVerifier("/tmp/ume-authenticator-password.json"), private readonly store?: EncryptedFileStore) {}
  getService() { return this.service; }
  async handle(req: IncomingMessage, res: ServerResponse) {
    const method = req.method || "GET"; const url = new URL(req.url || "/", "http://127.0.0.1");
    const origin = req.headers.origin;
    if (origin && origin !== "http://127.0.0.1" && !origin.startsWith("http://127.0.0.1:")) return send(res, 403, { error: "origin_not_allowed" });
    if (url.pathname === "/api/health" && method === "GET") return send(res, 200, { locked: !this.sessions.isValid(token(req)), version: "0.1.0" });
    try {
      if (url.pathname === "/api/session/unlock" && method === "POST") { const data = await body(req); if (!data.password || typeof data.password !== "string") return send(res, 400, { error: "invalid_password" }); if (!(await this.passwordVerifier.verifyOrInitialize(data.password))) return send(res, 401, { error: "invalid_password" }); if (this.store) this.service.loadEntries(await this.store.read()); return send(res, 200, { token: this.sessions.unlock() }); }
      if (!this.sessions.isValid(token(req))) return send(res, 401, { error: "locked" });
      if (url.pathname === "/api/session/lock" && method === "POST") { this.sessions.lock(); return send(res, 200, { locked: true }); }
      if (url.pathname === "/api/entries" && method === "GET") return send(res, 200, { entries: this.service.getCurrentCodes() });
      if (url.pathname === "/api/entries/import" && method === "POST") { const data = await body(req); const entries = parseImportText(String(data.text || "")); const output = this.service.importEntries(entries); if (this.store) await this.store.write(this.service.getEntries()); return send(res, 200, { entries: output }); }
      if (url.pathname === "/api/backup/export" && method === "POST") return send(res, 200, { format: "ume-authenticator/v1", warning: "Use the native local backup command for encrypted export." });
      const id = url.pathname.match(/^\/api\/entries\/([^/]+)$/)?.[1];
      if (id && method === "PATCH") { const data = await body(req); const entry = this.service.renameEntry(id, String(data.name || "")); if (this.store) await this.store.write(this.service.getEntries()); return send(res, 200, { entry }); }
      if (id && method === "DELETE") { this.service.deleteEntry(id); if (this.store) await this.store.write(this.service.getEntries()); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: "not_found" });
    } catch (error) { const code = error instanceof Error ? error.message.split(":")[0] : "request_failed"; return send(res, 400, { error: code }); }
  }
}

export function staticFile(root: string, req: IncomingMessage, res: ServerResponse): boolean {
  const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  const relative = pathname === "/" ? "/index.html" : pathname;
  const file = join(root, relative);
  if (!existsSync(file)) return false;
  const type = extname(file) === ".html" ? "text/html; charset=utf-8" : extname(file) === ".js" ? "text/javascript" : "text/css";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store", "content-security-policy": "default-src 'self'; connect-src 'self'" }); createReadStream(file).pipe(res); return true;
}
