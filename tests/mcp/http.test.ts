import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer, request as rawRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test, vi } from "vitest";
import { McpGrants } from "../../server/mcp/grants.js";
import { handleMcpHttp } from "../../server/mcp/http.js";
import { McpHttpToken } from "../../server/mcp/http-token.js";
import { createAuthenticatorMcpServer } from "../../server/mcp/server.js";
import { emptyDocument } from "../../server/store/file-store.js";

test("serves granted codes over Streamable HTTP and rejects unauthorized requests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-http-mcp-"));
  const credentialPath = join(dir, "mcp-http-token.sha256");
  const credential = new McpHttpToken(credentialPath);
  const grants = new McpGrants(join(dir, "mcp-grants"));
  const document = emptyDocument();
  document.entries.push({
    id: "counter-id", name: "Example", issuer: "Example", account: "alice@example.test",
    secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", type: "hotp", algorithm: "SHA1", digits: 6,
    counter: 0, groupId: "default",
  });
  const readDocument = vi.fn(async () => document);
  const server = createServer((req, res) => void handleMcpHttp(req, res, credential,
    () => createAuthenticatorMcpServer(grants, readDocument, "0.1.0")));
  const client = new Client({ name: "http-test", version: "0.1.0" });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing HTTP test address");
    const url = new URL(`http://127.0.0.1:${address.port}/mcp`);
    const request = (headers?: HeadersInit) => fetch(url, { method: "POST", headers });
    expect((await request({ Authorization: `Bearer ${"a".repeat(43)}` })).status).toBe(401);

    const token = await credential.rotate();
    expect((await stat(credentialPath)).mode & 0o777).toBe(0o600);
    expect(await readFile(credentialPath, "utf8")).not.toContain(token);
    const headers = { Authorization: `Bearer ${token}` };
    const denied = await request();
    expect(denied.status).toBe(401);
    expect(denied.headers.get("WWW-Authenticate")).toMatch(/^Bearer/);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    const hostileHostStatus = await new Promise<number | undefined>((resolve, reject) => {
      const probe = rawRequest(url, { method: "POST", headers: { ...headers, Host: "untrusted.test" } }, (response) => {
        response.resume();
        resolve(response.statusCode);
      });
      probe.on("error", reject);
      probe.end();
    });
    expect(hostileHostStatus).toBe(403);
    expect((await request({ ...headers, Origin: "https://untrusted.test" })).status).toBe(403);
    expect((await fetch(url, { headers })).status).toBe(405);
    expect(readDocument).not.toHaveBeenCalled();

    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(["get_code"]);
    const getCode = () => client.callTool({ name: "get_code", arguments: { alias: "fixture" } });
    expect(await getCode()).toMatchObject({ isError: true });
    expect(readDocument).not.toHaveBeenCalled();
    await grants.allow("fixture", "counter-id");
    expect((await getCode()).structuredContent).toEqual({ code: "755224", type: "hotp", remainingSeconds: null });
    await grants.revoke("fixture");
    expect(await getCode()).toMatchObject({ isError: true });
    await credential.rotate();
    expect((await request(headers)).status).toBe(401);
  } finally {
    await client.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
