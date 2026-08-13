import { describe, expect, test } from "vitest";
import { parseOtpAuthUri } from "../../server/otp/parse.js";

describe("otpauth parser", () => {
  test("parses TOTP URI", () => {
    const entry = parseOtpAuthUri("otpauth://totp/Example:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&algorithm=SHA1&digits=6&period=30");
    expect(entry.account).toBe("alice@example.com"); expect(entry.issuer).toBe("Example"); expect(entry.type).toBe("totp");
  });
  test("parses HOTP counter", () => {
    expect(parseOtpAuthUri("otpauth://hotp/Test:user?secret=JBSWY3DPEHPK3PXP&issuer=Test&counter=4").counter).toBe(4);
  });
  test("rejects malformed secret", () => {
    expect(() => parseOtpAuthUri("otpauth://totp/Test:user?secret=not-valid*&issuer=Test")).toThrow("invalid_secret");
  });
});
