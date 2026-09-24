import { expect, test } from "vitest";
import { AuthenticatorService } from "../../server/authenticator/service.js";
import { SessionManager } from "../../server/authenticator/session.js";
import { LocalApi } from "../../server/http/api.js";

function makeResponse() { const result: { status?: number; body?: string } = {}; return { result, response: { writeHead: (status: number, _headers: object) => { result.status = status; }, end: (text: string) => { result.body = text; } } as any }; }
function request(api: LocalApi, method: string, url: string, value?: unknown, token?: string) { const { result, response } = makeResponse(); return api.handle({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, [Symbol.asyncIterator]: async function* () { if (value !== undefined) yield Buffer.from(JSON.stringify(value)); } } as any, response).then(() => ({ status: result.status, body: JSON.parse(result.body || "{}") })); }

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
