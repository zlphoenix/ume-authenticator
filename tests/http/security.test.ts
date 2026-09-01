import { expect, test } from "vitest";
import { resolvePort, startLocalServer } from "../../server/http/start.js";

test("uses a stable local port by default while allowing explicit overrides", () => {
  expect(resolvePort(undefined, {})).toBe(60080);
  expect(resolvePort("61234", {})).toBe(61234);
});

test("server binds loopback", async () => { const started = await startLocalServer(0, "/tmp/ume-authenticator-missing"); const address = started.server.address() as any; expect(address.address).toBe("127.0.0.1"); started.server.close(); });
