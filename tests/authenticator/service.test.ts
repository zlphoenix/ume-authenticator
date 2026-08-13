import { expect, test } from "vitest";
import { authenticator } from "otplib";
import { AuthenticatorService } from "../../server/authenticator/service.js";

test("generates RFC-style TOTP and hides secret from DTO", () => { const secret = "JBSWY3DPEHPK3PXP"; const service = new AuthenticatorService(); service.importEntries([{ id: "a", name: "Demo", issuer: "Demo", account: "a", secret, type: "totp", algorithm: "SHA1", digits: 6, period: 30 }]); const dto = service.listEntries()[0]; expect(dto.code).toBe(authenticator.generate(secret)); expect(dto).not.toHaveProperty("secret"); });
