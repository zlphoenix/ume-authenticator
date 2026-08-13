import { expect, test } from "vitest";
import { startLocalServer } from "../../server/http/start.js";

test("server binds loopback", async () => { const started = await startLocalServer(0, "/tmp/ume-authenticator-missing"); const address = started.server.address() as any; expect(address.address).toBe("127.0.0.1"); started.server.close(); });
