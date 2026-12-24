import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AuthenticatorDocumentV2 } from "../../src/shared/types.js";
import { AuthenticatorService } from "../authenticator/service.js";
import { aliasSchema, type McpGrants } from "./grants.js";

export function createAuthenticatorMcpServer(
  grants: Pick<McpGrants, "get">,
  readDocument: () => Promise<AuthenticatorDocumentV2>,
  version: string,
) {
  const server = new McpServer({ name: "ume-authenticator", version });

  server.registerTool("get_code", {
    description: "Read the current one-time code for a locally authorized alias. Use the alias provided by the user.",
    inputSchema: z.strictObject({ alias: aliasSchema.describe("The exact authorized alias") }),
    outputSchema: z.strictObject({
      code: z.string().regex(/^(?:\d{6}|\d{8})$/),
      type: z.enum(["totp", "hotp"]),
      remainingSeconds: z.number().int().positive().nullable().describe("TOTP lifetime in seconds; null for HOTP"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ alias }) => {
    try {
      const entryId = await grants.get(alias);
      if (entryId !== undefined) {
        const service = new AuthenticatorService();
        service.load(await readDocument());
        const { code, type, remaining } = service.getCurrentCode(entryId);
        const result = { code, type, remainingSeconds: type === "totp" ? remaining : null };
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      }
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "entry_not_found") {
        return toolError("Could not read the local authenticator. Check macOS Keychain access and the local store.");
      }
    }
    return toolError("No available entry for this alias. Ask the user to authorize an existing entry locally.");
  });

  return server;
}

function toolError(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}
