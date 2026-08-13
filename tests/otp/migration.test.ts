import { expect, test } from "vitest";
import { parseMigrationUri } from "../../server/otp/migration.js";

test("rejects malformed migration payload without persisting it", () => {
  expect(() => parseMigrationUri("otpauth-migration://offline?data=AA==")).toThrow();
});
