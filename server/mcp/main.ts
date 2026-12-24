#!/usr/bin/env node
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import password from "@inquirer/password";
import { KeychainStore } from "../security/keychain.js";
import { PasswordVerifier } from "../security/password.js";
import { EncryptedFileStore } from "../store/file-store.js";
import { authenticatorDataDir } from "../store/location.js";
import { aliasSchema, McpGrants } from "./grants.js";
import { McpHttpToken } from "./http-token.js";
import { createAuthenticatorMcpServer } from "./server.js";
import packageJson from "../../package.json" with { type: "json" };

const usage = `Usage:
  ume-authenticator-mcp serve
  ume-authenticator-mcp list-entries
  ume-authenticator-mcp allow <alias> <entry-id>
  ume-authenticator-mcp revoke <alias>
  ume-authenticator-mcp rotate-http-token`;

async function main([command = "serve", ...args]: string[]) {
  if (command === "--help" || command === "-h") {
    process.stdout.write(`${usage}\n`);
    return;
  }

  const dataDir = authenticatorDataDir();
  const grants = new McpGrants(join(dataDir, "mcp-grants"));
  const readDocument = async () => {
    const key = await new KeychainStore().getDataKey();
    try {
      return await new EncryptedFileStore(join(dataDir, "store.enc"), key).read();
    } finally {
      key.fill(0);
    }
  };

  if (command === "serve" && args.length === 0) {
    const server = createAuthenticatorMcpServer(grants, readDocument, packageJson.version);
    process.stdin.once("end", () => void server.close());
    await server.connect(new StdioServerTransport());
    return;
  }

  const [alias, entryId] = args;
  const list = command === "list-entries" && args.length === 0;
  const allow = command === "allow" && args.length === 2 && Boolean(entryId);
  const revoke = command === "revoke" && args.length === 1;
  const rotate = command === "rotate-http-token" && args.length === 0;
  if (!list && !allow && !revoke && !rotate) throw new Error(usage);
  if ((allow || revoke) && !aliasSchema.safeParse(alias).success) {
    throw new Error("Use 1–64 lowercase letters, digits, underscores or hyphens for the alias. Start with a letter or digit.");
  }
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error("Run this command in an interactive terminal.");

  const verifier = new PasswordVerifier(join(dataDir, "password.json"));
  const passphrase = await password({ message: "ume-authenticator unlock password" }, { output: process.stderr });
  if (!await verifier.verify(passphrase)) throw new Error("Unlock failed. Use the password configured in ume-authenticator.");

  if (rotate) {
    const credential = new McpHttpToken(join(dataDir, "mcp-http-token.sha256"));
    process.stdout.write(`${await credential.rotate()}\n`);
    return;
  }

  if (revoke) {
    process.stdout.write(await grants.revoke(alias) ? "Alias revoked.\n" : "Alias was already absent.\n");
    return;
  }

  let document;
  try {
    document = await readDocument();
  } catch {
    throw new Error("Could not read the local authenticator. Check macOS Keychain access and the local store.");
  }

  if (list) {
    const entries = document.entries.map(({ id, name, issuer, account, groupId, type }) => (
      { id, name, issuer, account, group: document.groups.find((group) => group.id === groupId)?.name, type }
    ));
    process.stdout.write(`${JSON.stringify(entries, null, 2)}\n`);
    return;
  }

  if (document.entries.filter((entry) => entry.id === entryId).length !== 1) {
    throw new Error("Select an existing, unique entry ID from list-entries.");
  }
  await grants.allow(alias, entryId);
  process.stdout.write(`Alias ${alias} authorized.\n`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Command failed.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
