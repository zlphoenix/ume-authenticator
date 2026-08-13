import { randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { decryptJson, encryptJson } from "../../server/security/crypto-store.js";

test("encrypts and authenticates JSON", () => { const key = randomBytes(32); const value = [{ secret: "JBSWY3DPEHPK3PXP" }]; const a = encryptJson(value, key); const b = encryptJson(value, key); expect(a.ciphertext).not.toBe(b.ciphertext); expect(decryptJson(a, key)).toEqual(value); expect(() => decryptJson({ ...a, tag: randomBytes(16).toString("base64") }, key)).toThrow(); expect(JSON.stringify(a)).not.toContain("JBSWY3DPEHPK3PXP"); });
