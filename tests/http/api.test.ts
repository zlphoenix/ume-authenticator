import { expect, test } from "vitest";
import { LocalApi } from "../../server/http/api.js";

test("health does not expose entries or secrets", async () => { const api = new LocalApi(); const res = { writeHead: (_s: number, _h: object) => {}, end: (text: string) => { (res as any).body = text; } } as any; await api.handle({ method: "GET", url: "/api/health", headers: {} } as any, res); expect(res.body).not.toContain("secret"); expect(JSON.parse(res.body).locked).toBe(true); });
