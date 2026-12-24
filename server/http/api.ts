import { createReadStream, existsSync } from "node:fs";
import { extname, join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthenticatorService } from "../authenticator/service.js";
import { SessionManager } from "../authenticator/session.js";
import { parseImportText } from "../otp/parse.js";
import type { EncryptedFileStore } from "../store/file-store.js";
import { PasswordVerifier } from "../security/password.js";
import { encryptBackup } from "../security/backup.js";
import { aliasSchema, type McpGrants } from "../mcp/grants.js";
import type { McpHttpToken } from "../mcp/http-token.js";

const jsonHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; connect-src 'self'" };
function send(res: ServerResponse, status: number, body: unknown) { res.writeHead(status, jsonHeaders); res.end(JSON.stringify(body)); }
async function body(req: IncomingMessage): Promise<any> { let text = ""; for await (const chunk of req) { text += chunk.toString(); if (text.length > 256_000) throw new Error("body_too_large"); } return text ? JSON.parse(text) : {}; }
function token(req: IncomingMessage) { const value = req.headers.authorization; return value?.startsWith("Bearer ") ? value.slice(7) : undefined; }

export class LocalApi {
  private writes: Promise<void> = Promise.resolve();
  constructor(private readonly service = new AuthenticatorService(), private readonly sessions = new SessionManager(), private readonly passwordVerifier = new PasswordVerifier("/tmp/ume-authenticator-password.json"), private readonly store?: EncryptedFileStore, private readonly mcp?: { grants: McpGrants; credential: McpHttpToken }) {}
  getService() { return this.service; }
  async handle(req: IncomingMessage, res: ServerResponse) {
    const method = req.method || "GET"; const url = new URL(req.url || "/", "http://127.0.0.1");
    const origin = req.headers.origin;
    if (origin && origin !== "http://127.0.0.1" && !origin.startsWith("http://127.0.0.1:")) return send(res, 403, { error: "origin_not_allowed" });
    if (url.pathname === "/api/health" && method === "GET") return send(res, 200, { locked: !this.sessions.isValid(token(req)), version: "0.1.0" });
    try {
      if (url.pathname === "/api/session/unlock" && method === "POST") { const data = await body(req); if (!data.password || typeof data.password !== "string") return send(res, 400, { error: "invalid_password" }); if (!(await this.passwordVerifier.verifyOrInitialize(data.password))) return send(res, 401, { error: "invalid_password" }); if (this.store) this.service.load(await this.store.read()); return send(res, 200, { token: this.sessions.unlock() }); }
      if (!this.sessions.isValid(token(req))) return send(res, 401, { error: "locked" });
      if (url.pathname === "/api/session/lock" && method === "POST") { this.sessions.lock(); return send(res, 200, { locked: true }); }
      if (this.mcp && url.pathname.startsWith("/api/mcp/")) {
        return await this.handleMcpSetup(req, res, url.pathname, method, this.mcp);
      }
      if (url.pathname === "/api/groups" && method === "GET") return send(res, 200, { groups: this.service.listGroups() });
      if (url.pathname === "/api/groups" && method === "POST") { const data = await body(req); const group = await this.write(() => this.service.createGroup(String(data.name || ""))); return send(res, 200, { group }); }
      if (url.pathname === "/api/entries" && method === "GET") return send(res, 200, { entries: this.service.getCurrentCodes() });
      if (url.pathname === "/api/entries/import" && method === "POST") {
        const data = await body(req);
        if (data.groupId !== undefined && typeof data.groupId !== "string") throw new Error("invalid_group_id");
        const entries = parseImportText(String(data.text || ""));
        const output = await this.write(() => this.service.importEntries(entries, data.groupId));
        return send(res, 200, { importedCount: entries.length, entries: output });
      }
      if (url.pathname === "/api/backup/export" && method === "POST") { const data = await body(req); if (typeof data.password !== "string") throw new Error("invalid_backup_password"); const backup = await encryptBackup(this.service.document(), data.password); return send(res, 200, backup); }
      const groupId = url.pathname.match(/^\/api\/groups\/([^/]+)$/)?.[1];
      if (groupId && method === "PATCH") { const data = await body(req); const group = await this.write(() => { const id = decodeURIComponent(groupId); if (data.name !== undefined && data.collapsed !== undefined) { const name = String(data.name); const collapsed = data.collapsed; this.service.renameGroup(id, name); return this.service.setGroupCollapsed(id, collapsed); } if (data.name !== undefined) return this.service.renameGroup(id, String(data.name)); if (data.collapsed !== undefined) return this.service.setGroupCollapsed(id, data.collapsed); throw new Error("invalid_group"); }); return send(res, 200, { group }); }
      if (groupId && method === "DELETE") { await this.write(() => this.service.deleteGroup(decodeURIComponent(groupId))); return send(res, 200, { ok: true }); }
      const moveId = url.pathname.match(/^\/api\/entries\/([^/]+)\/move$/)?.[1];
      if (moveId && method === "POST") { const data = await body(req); if (typeof data.groupId !== "string") throw new Error("invalid_group_id"); const entry = await this.write(() => this.service.moveEntry(decodeURIComponent(moveId), data.groupId)); return send(res, 200, { entry }); }
      const id = url.pathname.match(/^\/api\/entries\/([^/]+)$/)?.[1];
      if (id && method === "PATCH") { const data = await body(req); const entry = await this.write(() => this.service.updateEntry(decodeURIComponent(id), data)); return send(res, 200, { entry }); }
      if (id && method === "DELETE") { await this.write(() => this.service.deleteEntry(decodeURIComponent(id))); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: "not_found" });
    } catch (error) { const code = error instanceof Error ? error.message.split(":")[0] : "request_failed"; return send(res, 400, { error: code }); }
  }

  private async handleMcpSetup(req: IncomingMessage, res: ServerResponse, path: string, method: string, { grants, credential }: NonNullable<LocalApi["mcp"]>) {
    if (path === "/api/mcp/grants" && method === "GET") {
      return send(res, 200, { grants: await grants.list(), httpUrl: `http://127.0.0.1:${req.socket.localPort}/mcp` });
    }
    if (path === "/api/mcp/http-token" && method === "POST") {
      return send(res, 200, { token: await credential.rotate() });
    }
    const match = /^\/api\/mcp\/grants\/([^/]+)$/.exec(path);
    if (!match) return send(res, 404, { error: "not_found" });
    const alias = aliasSchema.safeParse(match[1]);
    if (!alias.success) return send(res, 400, { error: "invalid_alias" });
    if (method === "PUT") {
      const data = await body(req);
      const entries = (this.store ? (await this.store.read()).entries : this.service.getEntries());
      if (typeof data?.entryId !== "string" || entries.filter(({ id }) => id === data.entryId).length !== 1) {
        return send(res, 400, { error: "entry_not_found" });
      }
      if (!this.sessions.isValid(token(req))) return send(res, 401, { error: "locked" });
      if (data.createOnly === true) {
        if (!await grants.allowNew(alias.data, data.entryId)) {
          return send(res, 409, { error: "alias_in_use" });
        }
      } else {
        await grants.allow(alias.data, data.entryId);
      }
      return send(res, 200, { alias: alias.data, entryId: data.entryId });
    }
    if (method === "DELETE") return send(res, 200, { revoked: await grants.revoke(alias.data) });
    return send(res, 404, { error: "not_found" });
  }

  private async write<T>(mutation: () => T): Promise<T> { let output!: T; const run = async () => { const before = this.service.document(); try { output = mutation(); await persist(this.service, this.store); } catch (error) { this.service.load(before); throw error; } }; const queued = this.writes.then(run, run); this.writes = queued.then(() => undefined, () => undefined); await queued; return output; }
}

async function persist(service: AuthenticatorService, store?: EncryptedFileStore) { if (store) await store.write(service.document()); }

export function staticFile(root: string, req: IncomingMessage, res: ServerResponse): boolean {
  const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  const relative = pathname === "/" ? "/index.html" : pathname;
  const file = join(root, relative);
  if (!existsSync(file)) return false;
  const type = extname(file) === ".html" ? "text/html; charset=utf-8" : extname(file) === ".js" ? "text/javascript" : "text/css";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store", "content-security-policy": "default-src 'self'; connect-src 'self'" }); createReadStream(file).pipe(res); return true;
}
