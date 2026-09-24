import { expect, test } from "vitest";
import { authenticator } from "otplib";
import { AuthenticatorService } from "../../server/authenticator/service.js";

const secret = "JBSWY3DPEHPK3PXP";
const item = { id: "a", name: "Demo", issuer: "Demo", account: "a", secret, type: "totp" as const, algorithm: "SHA1" as const, digits: 6 as const, period: 30 };

test("generates RFC-style TOTP and hides secret from DTO", () => { const service = new AuthenticatorService(); service.importEntries([item]); const dto = service.listEntries()[0]; expect(dto.code).toBe(authenticator.generate(secret)); expect(dto).not.toHaveProperty("secret"); });

test("forbids renaming and deleting the default group", () => {
  const service = new AuthenticatorService();
  expect(() => service.renameGroup("default", "其他")).toThrow("default_group_protected");
  expect(() => service.deleteGroup("default")).toThrow("default_group_protected");
});

test("moves a deleted group's entries to default without exposing secrets", () => {
  const service = new AuthenticatorService();
  service.importEntries([item]);
  const work = service.createGroup("工作");
  service.moveEntry("a", work.id);
  service.deleteGroup(work.id);
  expect(service.listEntries()[0]).toMatchObject({ groupId: "default" });
  expect(service.listEntries()[0]).not.toHaveProperty("secret");
});

test("updates issuer account and name, and imports into a specified group", () => {
  const service = new AuthenticatorService();
  service.importEntries([item]);
  expect(service.updateEntry("a", { name: "新名称", issuer: "测试环境", account: "用户" })).toMatchObject({ name: "新名称", issuer: "测试环境", account: "用户" });
  const group = service.createGroup("工作");
  expect(service.importEntries([{ ...item, id: "b" }], group.id)[1]).toMatchObject({ groupId: group.id });
});

test("does not partially update an entry when another display field is invalid", () => {
  const service = new AuthenticatorService(); service.importEntries([item]);
  expect(() => service.updateEntry("a", { name: "changed", issuer: "" })).toThrow("invalid_entry");
  expect(service.listEntries()[0]).toMatchObject({ name: "Demo", issuer: "Demo" });
});
