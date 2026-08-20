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
  return "导入失败，请检查 URI 格式";
}
