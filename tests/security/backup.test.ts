import { expect, test } from "vitest";
import { decryptBackup, encryptBackup } from "../../server/security/backup.js";

test("encrypts and decrypts a complete backup without exposing plaintext", async () => {
  const document = { version: 2 as const, groups: [{ id: "default", name: "默认分组", collapsed: false }], entries: [{ id: "a", name: "Demo", issuer: "Service", account: "alice", secret: "JBSWY3DPEHPK3PXP", type: "totp" as const, algorithm: "SHA1" as const, digits: 6 as const, period: 30, groupId: "default" }] };
  const backup = await encryptBackup(document, "backup-pass");
  expect(JSON.stringify(backup)).not.toContain(document.entries[0].secret);
  await expect(decryptBackup(backup, "backup-pass")).resolves.toEqual(document);
});

test("rejects a backup password shorter than eight characters", async () => {
  await expect(encryptBackup({ version: 2, groups: [], entries: [] }, "short")).rejects.toThrow("invalid_backup_password");
});
