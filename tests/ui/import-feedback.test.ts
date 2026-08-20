import { expect, test } from "vitest";
import { importErrorMessage } from "../../src/import-feedback.js";

test.each([
  ["locked", "本地服务已锁定，请重新解锁后再导入"],
  ["invalid_migration_payload", "无法解析 Google Authenticator 数据，请确认导入内容完整"],
  ["invalid_migration_length", "无法解析 Google Authenticator 数据，请确认导入内容完整"],
  ["invalid_secret", "导入内容中的密钥格式无效"],
  ["request_failed", "导入失败，请检查 URI 格式"],
])("maps %s to a safe visible message", (code, expected) => {
  expect(importErrorMessage(code)).toBe(expected);
});

test("does not reflect unknown server errors into the UI", () => {
  expect(importErrorMessage("secret-content-from-server")).toBe("导入失败，请检查 URI 格式");
});
