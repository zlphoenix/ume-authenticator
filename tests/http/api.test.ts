import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EncryptedFileStore } from "../../server/store/file-store.js";
import { expect, test } from "vitest";
import { AuthenticatorService } from "../../server/authenticator/service.js";
import { SessionManager } from "../../server/authenticator/session.js";
import { LocalApi } from "../../server/http/api.js";
import { McpGrants } from "../../server/mcp/grants.js";
import { McpHttpToken } from "../../server/mcp/http-token.js";

function makeResponse() { const result: { status?: number; body?: string } = {}; return { result, response: { writeHead: (status: number, _headers: object) => { result.status = status; }, end: (text: string) => { result.body = text; } } as any }; }
function request(api: LocalApi, method: string, url: string, value?: unknown, token?: string) { const { result, response } = makeResponse(); return api.handle({ method, url, socket: { localPort: 60080 }, headers: token ? { authorization: `Bearer ${token}` } : {}, [Symbol.asyncIterator]: async function* () { if (value !== undefined) yield Buffer.from(JSON.stringify(value)); } } as any, response).then(() => ({ status: result.status, body: JSON.parse(result.body || "{}") })); }

test("MCP setup uses the unlocked web session and grants only existing entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-mcp-setup-"));
  try {
    const grants = new McpGrants(join(dir, "mcp-grants"));
    const credential = new McpHttpToken(join(dir, "mcp-http-token.sha256"));
    const sessions = new SessionManager();
    const service = new AuthenticatorService();
    service.importEntries([{ id: "entry-1", name: "Demo", issuer: "Example", account: "alice", secret: "JBSWY3DPEHPK3PXP", type: "totp", algorithm: "SHA1", digits: 6, period: 30 }]);
    const api = new LocalApi(service, sessions, undefined, undefined, { grants, credential });
    const token = sessions.unlock();
    const grantPath = "/api/mcp/grants/example";
    const tokenPath = "/api/mcp/http-token";
    expect((await request(api, "GET", "/api/mcp/grants")).status).toBe(401);
    expect((await request(api, "PUT", grantPath, { entryId: "entry-1" })).status).toBe(401);
    expect((await request(api, "POST", tokenPath)).status).toBe(401);
    expect((await request(api, "PUT", "/api/mcp/grants/Bad", { entryId: "entry-1" }, token)).status).toBe(400);
    expect((await request(api, "PUT", grantPath, { entryId: "missing" }, token)).status).toBe(400);
    expect((await request(api, "PUT", grantPath, { entryId: "entry-1" }, token)).status).toBe(200);
    expect(await grants.get("example")).toBe("entry-1");
    expect((await request(api, "PUT", grantPath, { entryId: "entry-1", createOnly: true }, token)).status).toBe(200);
    service.importEntries([{ ...service.getEntries()[0], id: "entry-2" }]);
    expect(await request(api, "PUT", grantPath, { entryId: "entry-2", createOnly: true }, token)).toEqual({
      status: 409, body: { error: "alias_in_use" },
    });
    expect((await request(api, "GET", "/api/mcp/grants", undefined, token)).body).toEqual({
      grants: [{ alias: "example", entryId: "entry-1" }], httpUrl: "http://127.0.0.1:60080/mcp",
    });
    const created = await request(api, "POST", tokenPath, undefined, token);
    expect(created.status).toBe(200);
    expect(await credential.accepts(`Bearer ${created.body.token}`)).toBe(true);
    expect((await request(api, "DELETE", grantPath, undefined, token)).body).toEqual({ revoked: true });
    expect(await grants.get("example")).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("health does not expose entries or secrets", async () => { const api = new LocalApi(); const res = { writeHead: (_s: number, _h: object) => {}, end: (text: string) => { (res as any).body = text; } } as any; await api.handle({ method: "GET", url: "/api/health", headers: {} } as any, res); expect(res.body).not.toContain("secret"); expect(JSON.parse(res.body).locked).toBe(true); });

test("imports a Google migration URI through the JSON API", async () => {
  const entry = [
    0x0a, 0x05, 0x01, 0x02, 0x03, 0x04, 0x05,
    0x12, 0x05, ...Buffer.from("alice"),
    0x1a, 0x03, ...Buffer.from("Dev"),
    0x20, 0x01, 0x28, 0x01, 0x30, 0x02,
  ];
  const payload = [0x0a, entry.length, ...entry, 0x10, 0x01, 0x18, 0x01, 0x20, 0x00];
  const uri = `otpauth-migration://offline?data=${Buffer.from(payload).toString("base64")}`;
  const sessions = new SessionManager();
  const token = sessions.unlock();
  const api = new LocalApi(new AuthenticatorService(), sessions);
  const importRes = { writeHead: (status: number, _h: object) => { (importRes as any).status = status; }, end: (text: string) => { (importRes as any).body = text; } } as any;
  await api.handle({ method: "POST", url: "/api/entries/import", headers: { authorization: `Bearer ${token}` }, [Symbol.asyncIterator]: async function* () { yield Buffer.from(JSON.stringify({ text: uri })); } } as any, importRes);
  expect(importRes.status).toBe(200);
  expect(JSON.parse(importRes.body).entries[0]).toMatchObject({ account: "alice", issuer: "Dev" });
});

test("requires an unlocked bearer session for group creation", async () => {
  const api = new LocalApi();
  await expect(request(api, "POST", "/api/groups", { name: "工作" })).resolves.toMatchObject({ status: 401 });
});

test("creates a group, imports into it, edits and moves an entry through the API", async () => {
  const sessions = new SessionManager(); const token = sessions.unlock(); const api = new LocalApi(new AuthenticatorService(), sessions);
  const group = await request(api, "POST", "/api/groups", { name: "工作" }, token);
  const importResult = await request(api, "POST", "/api/entries/import", { text: "otpauth://totp/Service:alice?secret=JBSWY3DPEHPK3PXP&issuer=Service", groupId: group.body.group.id }, token);
  expect(importResult.body.entries[0]).toMatchObject({ groupId: group.body.group.id });
  expect(importResult.body.entries[0]).not.toHaveProperty("secret");
  const edited = await request(api, "PATCH", `/api/entries/${importResult.body.entries[0].id}`, { issuer: "测试环境", account: "alice" }, token);
  expect(edited.body.entry).toMatchObject({ issuer: "测试环境", account: "alice" });
  const moved = await request(api, "POST", `/api/entries/${importResult.body.entries[0].id}/move`, { groupId: "default" }, token);
  expect(moved.body.entry).toMatchObject({ groupId: "default" });
});

test("returns default_group_protected without deleting the default group", async () => {
  const sessions = new SessionManager(); const api = new LocalApi(new AuthenticatorService(), sessions);
  const result = await request(api, "DELETE", "/api/groups/default", undefined, sessions.unlock());
  expect(result).toMatchObject({ status: 400, body: { error: "default_group_protected" } });
});

test("rolls back a write when encrypted persistence fails", async () => {
  const sessions = new SessionManager(); const service = new AuthenticatorService();
  const store = { write: async () => { throw new Error("disk_failed"); } } as any;
  const api = new LocalApi(service, sessions, undefined, store);
  const result = await request(api, "POST", "/api/groups", { name: "不会保存" }, sessions.unlock());
  expect(result).toMatchObject({ status: 400, body: { error: "disk_failed" } });
  expect(service.listGroups()).toEqual([{ id: "default", name: "默认分组", collapsed: false }]);
});

test("exports an encrypted complete backup without plaintext secrets", async () => {
  const sessions = new SessionManager(); const service = new AuthenticatorService(); const token = sessions.unlock();
  service.importEntries([{ id: "a", name: "Demo", issuer: "Service", account: "alice", secret: "JBSWY3DPEHPK3PXP", type: "totp", algorithm: "SHA1", digits: 6, period: 30 }]);
  const api = new LocalApi(service, sessions);
  const result = await request(api, "POST", "/api/backup/export", { password: "backup-pass" }, token);
  expect(result).toMatchObject({ status: 200, body: { format: "ume-authenticator/backup-v1", cipher: "aes-256-gcm", payload: expect.any(String) } });
  expect(JSON.stringify(result.body)).not.toContain("JBSWY3DPEHPK3PXP");
});

test("rejects backup export without a backup password", async () => {
  const sessions = new SessionManager(); const api = new LocalApi(new AuthenticatorService(), sessions);
  const result = await request(api, "POST", "/api/backup/export", {}, sessions.unlock());
  expect(result).toMatchObject({ status: 400, body: { error: "invalid_backup_password" } });
});

test("does not export a backup while locked", async () => {
  const api = new LocalApi();
  const result = await request(api, "POST", "/api/backup/export", { password: "backup-pass" });
  expect(result).toMatchObject({ status: 401, body: { error: "locked" } });
});

test("imports a whole migration batch, counts only new entries and persists the expanded target", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-batch-"));
  try {
    const store = new EncryptedFileStore(join(dir, "store.enc"), Buffer.alloc(32, 7));
    const service = new AuthenticatorService();
    const sessions = new SessionManager();
    const token = sessions.unlock();
    const api = new LocalApi(service, sessions, undefined, store);
    const other = service.createGroup("其他");
    service.setGroupCollapsed(other.id, true);
    await request(api, "POST", "/api/entries/import", { text: "otpauth://totp/Dev:first?secret=JBSWY3DPEHPK3PXP" }, token);
    service.setGroupCollapsed("default", true);

    const batch = Array.from({ length: 8 }, (_, i) => {
      const name = Buffer.from(`测试 ${i}`);
      const entry = [
        10, 5, 0xfb, 0xfb, 0xfb, 0xfb, i,
        18, name.length, ...name, 26, 3, ...Buffer.from("Dev"),
        32, 1, 40, 1, 48, 2,
      ];
      return [10, entry.length, ...entry];
    }).flat();
    const data = Buffer.from([...batch, 16, 2, 24, 1, 32, 0]).toString("base64");
    const text = `otpauth-migration://offline?data=${encodeURIComponent(data)}`;
    const result = await request(api, "POST", "/api/entries/import", { text, groupId: "default" }, token);
    expect(result.status).toBe(200);
    expect(result.body.entries).toHaveLength(9);
    expect(result.body.entries[8]).toMatchObject({ account: "测试 7", groupId: "default" });
    expect(JSON.stringify(result.body)).not.toContain("secret");
    const saved = await store.read();
    expect(saved.entries).toHaveLength(9);
    expect(saved.groups.map(g => g.collapsed)).toEqual([false, true]);
    expect(result.body.importedCount).toBe(8);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects a blank import without changing a collapsed group", async () => {
  const sessions = new SessionManager();
  const service = new AuthenticatorService();
  service.setGroupCollapsed("default", true);
  const api = new LocalApi(service, sessions);
  const result = await request(api, "POST", "/api/entries/import", { text: " \n " }, sessions.unlock());
  expect(result).toMatchObject({ status: 400, body: { error: "empty_import" } });
  expect(service.listGroups()[0].collapsed).toBe(true);
});
