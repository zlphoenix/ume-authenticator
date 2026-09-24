import { expect, test } from "vitest";
import { advanceCountdown } from "../../src/countdown.js";

const dto = (value: Partial<{ type: "totp" | "hotp"; remaining: number }> = {}) => ({ id: "a", name: "Demo", issuer: "Demo", account: "user", type: "totp" as const, algorithm: "SHA1" as const, digits: 6 as const, groupId: "default", code: "123456", remaining: 2, ...value });

test("decrements TOTP remaining without requesting a refresh before zero", () => {
  expect(advanceCountdown([dto({ remaining: 2 })])).toEqual({ entries: [expect.objectContaining({ remaining: 1 })], refreshNeeded: false });
});

test("requests one refresh when a TOTP period reaches zero", () => {
  expect(advanceCountdown([dto({ remaining: 1 })]).refreshNeeded).toBe(true);
});

test("does not refresh HOTP entries", () => {
  expect(advanceCountdown([dto({ type: "hotp", remaining: 0 })]).refreshNeeded).toBe(false);
});

test("requests refresh immediately after a delayed browser timer crosses a period boundary", () => {
  expect(advanceCountdown([dto({ remaining: 3 })], 10)).toEqual({ entries: [expect.objectContaining({ remaining: 0 })], refreshNeeded: true });
});
