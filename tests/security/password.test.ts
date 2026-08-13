import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PasswordVerifier } from "../../server/security/password.js";

test("initializes once and rejects the wrong password", async () => { const dir = await mkdtemp(join(tmpdir(), "ume-auth-password-")); const verifier = new PasswordVerifier(join(dir, "password.json")); expect(await verifier.verifyOrInitialize("correct horse battery" )).toBe(true); expect(await verifier.verifyOrInitialize("wrong password" )).toBe(false); await rm(dir, { recursive: true, force: true }); });
