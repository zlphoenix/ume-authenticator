import { expect, test } from "vitest";
import { parseMigrationUri } from "../../server/otp/migration.js";

function migrationUri(bytes: number[]): string {
  return `otpauth-migration://offline?data=${Buffer.from(bytes).toString("base64")}`;
}

const syntheticEntry = [
  0x0a, 0x05, 0x01, 0x02, 0x03, 0x04, 0x05,
  0x12, 0x05, ...Buffer.from("alice"),
  0x1a, 0x03, ...Buffer.from("Dev"),
  0x20, 0x01,
  0x28, 0x01,
  0x30, 0x02,
];

const syntheticPayload = [
  0x0a, syntheticEntry.length, ...syntheticEntry,
  0x10, 0x01,
  0x18, 0x01,
  0x20, 0x00,
];

test("rejects malformed migration payload without persisting it", () => {
  expect(() => parseMigrationUri("otpauth-migration://offline?data=AA==")).toThrow();
});

test("parses Google migration secrets stored as raw bytes", () => {
  const entries = parseMigrationUri(migrationUri(syntheticPayload));
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    account: "alice",
    issuer: "Dev",
    secret: "AEBAGBAF",
    type: "totp",
    algorithm: "SHA1",
    digits: 6,
  });
});

test.each([
  ["length-delimited", [0x2a, 0x04, 0x01, 0x02]],
  ["negative-length", [0x2a, 0xff, 0xff, 0xff, 0xff, 0x0f]],
  ["fixed64", [0x31, 0x01, 0x02, 0x03]],
  ["fixed32", [0x3d, 0x01, 0x02]],
])("rejects truncated unknown %s metadata", (_name, truncatedField) => {
  expect(() => parseMigrationUri(migrationUri([...syntheticPayload, ...truncatedField]))).toThrow("invalid_migration_length");
});

test.each(["+", "%2B", "%252B"])("preserves Base64 plus signs represented by %s", plus => {
  const payload = [...syntheticPayload];
  payload.splice(4, 5, 0xfb, 0xfb, 0xfb, 0xfb, 0xfb);
  const uri = migrationUri(payload);
  expect(uri).toContain("+");
  expect(parseMigrationUri(uri.replaceAll("+", plus))[0].secret).toBe("7P57X673");
});
