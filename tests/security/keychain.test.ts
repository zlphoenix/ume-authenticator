import { expect, test } from "vitest";
import { KeychainStore } from "../../server/security/keychain.js";

test("creates and reads a key through injected Keychain runner", async () => { let value = ""; const runner = async (args: string[]) => { if (args[0] === "find-generic-password") { if (!value) throw new Error("missing"); return { stdout: value, stderr: "" }; } value = args.at(-1)!; return { stdout: "", stderr: "" }; }; const store = new KeychainStore(runner); const first = await store.getOrCreateDataKey(); const second = await store.getOrCreateDataKey(); expect(first).toEqual(second); });

test("reading an inaccessible key never attempts to replace it", async () => {
  const commands: string[] = [];
  const store = new KeychainStore(async ([command]) => {
    commands.push(command);
    throw new Error("access denied");
  });

  await expect(store.getDataKey()).rejects.toThrow("access denied");
  expect(commands).toEqual(["find-generic-password"]);
});
