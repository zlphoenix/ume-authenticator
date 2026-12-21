import { expect, test } from "vitest";
import { importErrorMessage, readImportResult } from "../../src/import-feedback.js";

test.each([
  ["empty_import", "请输入要导入的内容"],
  ["locked", "本地服务已锁定，请重新解锁后再导入"],
  ["invalid_migration_payload", "无法解析 Google Authenticator 数据，请确认导入内容完整"],
  ["invalid_migration_length", "无法解析 Google Authenticator 数据，请确认导入内容完整"],
  ["invalid_secret", "导入内容中的密钥格式无效"],
  ["default_group_protected", "默认分组不能删除或改名"],
  ["group_not_found", "目标分组不存在，请刷新后重试"],
  ["entry_not_found", "验证码条目不存在，请刷新后重试"],
  ["invalid_backup_password", "备份口令无效，或备份文件已损坏"],
  ["invalid_backup", "备份文件格式无效"],
  ["request_failed", "导入失败，请检查 URI 格式"],
])("maps %s to a safe visible message", (code, expected) => {
  expect(importErrorMessage(code)).toBe(expected);
});

test("does not reflect unknown server errors into the UI", () => {
  expect(importErrorMessage("secret-content-from-server")).toBe("导入失败，请检查 URI 格式");
});

test("reports the size of the batch separately from the full list", async () => {
  const entries = ["a", "b", "c"].map(id => ({ id, groupId: "default" }));
  expect(await readImportResult(Response.json({ entries, importedCount: 2 }))).toEqual({ entries, importedCount: 2 });
});

test.each(["", "{}", '{"entries":[],"importedCount":1}', '{"entries":[{}],"importedCount":0}'])(
  "does not confirm an empty or inconsistent 200 response (%s)", async body => {
    expect(await readImportResult(new Response(body))).toBeNull();
  }
);
