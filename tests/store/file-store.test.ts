import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { encryptJson } from "../../server/security/crypto-store.js";
import { EncryptedFileStore } from "../../server/store/file-store.js";

const key = Buffer.alloc(32, 7);
const entry = { id: "legacy", name: "Legacy", issuer: "Issuer", account: "account", secret: "JBSWY3DPEHPK3PXP", type: "totp" as const, algorithm: "SHA1" as const, digits: 6 as const, period: 30 };

test("migrates a legacy encrypted entry array into the default group", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-authenticator-store-"));
  try {
    const path = join(dir, "store.enc");
    await writeFile(path, JSON.stringify(encryptJson([entry], key)), { mode: 0o600 });
    const store = new EncryptedFileStore(path, key);

    await expect(store.read()).resolves.toMatchObject({
      version: 2,
      groups: [{ id: "default", name: "默认分组", collapsed: false }],
      entries: [expect.objectContaining({ id: "legacy", groupId: "default" })],
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("round trips group collapse state and entry group IDs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-authenticator-store-"));
  try {
    const store = new EncryptedFileStore(join(dir, "store.enc"), key);
    await store.write({ version: 2, groups: [{ id: "default", name: "默认分组", collapsed: false }, { id: "work", name: "工作", collapsed: true }], entries: [{ ...entry, groupId: "work" }] });

    await expect(store.read()).resolves.toEqual(expect.objectContaining({ groups: expect.arrayContaining([expect.objectContaining({ id: "work", collapsed: true })]), entries: [expect.objectContaining({ groupId: "work" })] }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects a V2 entry referring to a missing group", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-authenticator-store-"));
  try {
    const path = join(dir, "store.enc");
    await writeFile(path, JSON.stringify(encryptJson({ version: 2, groups: [{ id: "default", name: "默认分组", collapsed: false }], entries: [{ ...entry, groupId: "missing" }] }, key)), { mode: 0o600 });
    await expect(new EncryptedFileStore(path, key).read()).rejects.toThrow("store_read_failed");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects a malformed legacy entry instead of deferring the failure until code generation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ume-authenticator-store-"));
  try {
    const path = join(dir, "store.enc");
    await writeFile(path, JSON.stringify(encryptJson([{ id: "broken" }], key)), { mode: 0o600 });
    await expect(new EncryptedFileStore(path, key).read()).rejects.toThrow("store_read_failed");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
