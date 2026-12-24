import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test, vi } from "vitest";
import type { OtpEntry } from "../../src/shared/types.js";
import { McpGrants } from "../../server/mcp/grants.js";
import { createAuthenticatorMcpServer } from "../../server/mcp/server.js";
import { emptyDocument, EncryptedFileStore } from "../../server/store/file-store.js";

const entry: OtpEntry = {
  id: "totp-id", name: "Internal service", issuer: "Example", account: "alice@example.test",
  secret: Buffer.from("12345678901234567890123456789012").toString("hex"),
  type: "totp", algorithm: "SHA256", digits: 8, period: 60, groupId: "default",
};

test("exposes only authorized codes and reflects grant and store changes during a session", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-mcp-test-"));
  const grantDir = join(dir, "mcp-grants");
  const grants = new McpGrants(grantDir);
  const store = new EncryptedFileStore(join(dir, "store.enc"), Buffer.alloc(32, 7));
  const readDocument = vi.fn(() => store.read());
  const server = createAuthenticatorMcpServer(grants, readDocument, "0.1.0");
  const client = new Client({ name: "test", version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const clock = vi.spyOn(Date, "now").mockReturnValue(119_000);
  const document = emptyDocument();
  document.entries.push(entry, {
    ...entry, id: "hotp-id", type: "hotp", algorithm: "SHA1", digits: 6, period: undefined, counter: 0,
    secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
  });
  const getCode = (args: Record<string, unknown>) => client.callTool({ name: "get_code", arguments: args });

  try {
    await store.write(document);
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(["get_code"]);
    expect(await getCode({})).toMatchObject({ isError: true });
    expect(await getCode({ alias: "../store" })).toMatchObject({ isError: true });
    expect(await getCode({ alias: "unlisted" })).toMatchObject({ isError: true });
    expect(readDocument).not.toHaveBeenCalled();

    await grants.allow("work-vpn", entry.id);
    expect((await stat(grantDir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(grantDir, "work-vpn.json"))).mode & 0o777).toBe(0o600);

    const totp = await getCode({ alias: "work-vpn" });
    expect(totp.structuredContent).toEqual({ code: "46119246", type: "totp", remainingSeconds: 1 });
    expect(totp.content).toEqual([{ type: "text", text: JSON.stringify(totp.structuredContent) }]);
    expect(await getCode({ alias: "work-vpn", entryId: "hotp-id" })).toMatchObject({ isError: true });

    await grants.allow("counter", "hotp-id");
    const hotp = await getCode({ alias: "counter" });
    expect(hotp.structuredContent).toEqual({ code: "755224", type: "hotp", remainingSeconds: null });
    expect(await getCode({ alias: "counter" })).toEqual(hotp);

    expect(await grants.revoke("work-vpn")).toBe(true);
    expect(await grants.revoke("work-vpn")).toBe(false);
    expect(await getCode({ alias: "work-vpn" })).toMatchObject({ isError: true });
    await store.write({ ...document, entries: [entry] });
    expect(await getCode({ alias: "counter" })).toMatchObject({ isError: true });
  } finally {
    clock.mockRestore();
    await client.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
