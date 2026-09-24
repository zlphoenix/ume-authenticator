const migrationErrors = new Set([
  "invalid_migration_field",
  "invalid_migration_length",
  "invalid_migration_payload",
  "invalid_migration_scheme",
  "invalid_migration_varint",
]);

export function importErrorMessage(code: string): string {
  if (code === "locked") return "本地服务已锁定，请重新解锁后再导入";
  if (migrationErrors.has(code)) return "无法解析 Google Authenticator 数据，请确认导入内容完整";
  if (code === "invalid_secret") return "导入内容中的密钥格式无效";
  if (code === "default_group_protected") return "默认分组不能删除或改名";
  if (code === "group_not_found") return "目标分组不存在，请刷新后重试";
  if (code === "entry_not_found") return "验证码条目不存在，请刷新后重试";
  if (code === "invalid_backup_password") return "备份口令无效，或备份文件已损坏";
  if (code === "invalid_backup") return "备份文件格式无效";
  return "导入失败，请检查 URI 格式";
}
