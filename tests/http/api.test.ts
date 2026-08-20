import { expect, test } from "vitest";
import { AuthenticatorService } from "../../server/authenticator/service.js";
import { SessionManager } from "../../server/authenticator/session.js";
import { LocalApi } from "../../server/http/api.js";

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
