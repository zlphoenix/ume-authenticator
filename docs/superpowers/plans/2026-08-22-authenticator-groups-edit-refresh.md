# Ume Authenticator 分组、编辑与倒计时刷新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不暴露 TOTP secret 的前提下，加入可持久化分组、条目显示字段编辑/删除、确认式跨组拖拽和周期边界验证码刷新。

**Architecture:** 将加密存储从条目数组演进到有版本的文档，由服务层统一维护默认分组和所有领域不变量。HTTP 层只编排经过会话鉴权的服务层操作，Vue 前端使用分组集合和条目 DTO 渲染，倒计时仅更新内存并在过期边界合并一次刷新请求。

**Tech Stack:** Node.js、TypeScript、Node `http`、Vue 3 Composition API、Vitest、otplib、AES-256-GCM 现有加密存储。

**Spec:** `docs/superpowers/specs/2026-08-20-groups-edit-refresh-design.md`

## Global Constraints

- 服务继续只监听 `127.0.0.1`，所有接口继续使用 `cache-control: no-store` 和同源/会话校验。
- `secret` 仅在 `OtpEntry` 和加密存储中出现；绝不进入 DTO、HTTP 响应、异常、浏览器拖拽数据、测试快照或日志。
- `default` 是唯一默认分组 ID，显示名称为“默认分组”，不可删除、不可改名。
- 旧加密数据中的裸 `OtpEntry[]` 必须迁移到 V2 文档，每条历史记录的 `groupId` 为 `default`。
- 先写失败测试并运行确认失败，再写生产实现；每个任务完成后运行对应聚焦测试。
- 不添加云同步、密钥编辑/展示、浏览器自动填充或 HOTP 自动刷新。

---

## 文件结构

- `src/shared/types.ts`：分组、版本化持久化文档、扩展的 `OtpEntry` 与安全 `EntryDto` 类型。
- `server/store/file-store.ts`：旧数组迁移、V2 文档验证和加密读写。
- `server/authenticator/service.ts`：默认分组不变量、分组/条目领域操作、无密钥 DTO。
- `server/http/api.ts`：会话保护的分组和条目 HTTP 路由；写操作后持久化。
- `src/App.vue`：分组 UI、编辑/导入/管理弹窗、拖放确认与倒计时刷新生命周期。
- `src/styles.css`：分组与条目动作、模态框、拖放状态的样式。
- `tests/store/file-store.test.ts`：存储迁移和 V2 完整性测试。
- `tests/authenticator/service.test.ts`：服务层分组/条目行为测试。
- `tests/http/api.test.ts`：接口鉴权、路由、错误码和敏感字段隔离测试。
- `tests/ui/countdown.test.ts`：从 Vue 组件抽出的倒计时状态机测试。

## Task 1: 类型与加密存储 V2 迁移

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `server/store/file-store.ts`
- Create: `tests/store/file-store.test.ts`

**Interfaces:**
- Produces `DEFAULT_GROUP_ID = "default"`、`AuthenticatorGroup`、`AuthenticatorDocumentV2`。
- Produces `EncryptedFileStore.read(): Promise<AuthenticatorDocumentV2>` 与 `write(document: AuthenticatorDocumentV2): Promise<void>`。
- Later tasks consume only a validated document with exactly one usable default group and entries with valid group references.

- [ ] **Step 1: 写入旧条目数组迁移到默认分组的失败测试**

```ts
test("migrates a legacy encrypted entry array into the default group", async () => {
  // encrypt a literal legacy array using the real crypto helper and write it to a temp file
  await expect(store.read()).resolves.toMatchObject({
    version: 2,
    groups: [{ id: "default", name: "默认分组", collapsed: false }],
    entries: [expect.objectContaining({ id: "legacy", groupId: "default" })],
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- --run tests/store/file-store.test.ts`

Expected: FAIL，因为当前 `read()` 返回数组而非 V2 文档。

- [ ] **Step 3: 写入 V2 正常读写与非法引用拒绝的失败测试**

```ts
test("round trips group collapse state and entry group IDs", async () => {
  await store.write({ version: 2, groups: [{ id: "default", name: "默认分组", collapsed: false }, { id: "work", name: "工作", collapsed: true }], entries: [entry({ groupId: "work" })] });
  await expect(store.read()).resolves.toEqual(expect.objectContaining({ groups: expect.arrayContaining([expect.objectContaining({ id: "work", collapsed: true })]), entries: [expect.objectContaining({ groupId: "work" })] }));
});

test("rejects a V2 entry referring to a missing group", async () => {
  // write a real encrypted V2 payload where groupId is "missing"
  await expect(store.read()).rejects.toThrow("store_read_failed");
});
```

- [ ] **Step 4: 实现最小的类型、迁移和验证**

```ts
export const DEFAULT_GROUP_ID = "default";
export const defaultGroup = (): AuthenticatorGroup => ({ id: DEFAULT_GROUP_ID, name: "默认分组", collapsed: false });

function normalizeDocument(value: unknown): AuthenticatorDocumentV2 {
  if (Array.isArray(value)) return { version: 2, groups: [defaultGroup()], entries: value.map((entry) => ({ ...entry, groupId: DEFAULT_GROUP_ID })) };
  // Require version 2, a single valid default group, nonempty/unique group IDs, and every entry groupId.
}
```

`read()` 对 `ENOENT` 返回 `{ version: 2, groups: [defaultGroup()], entries: [] }`；其他解密、结构或引用错误统一抛出 `store_read_failed`。`write()` 先在内存验证，再通过现有私有权限与 AES-GCM 路径写入。

- [ ] **Step 5: 运行聚焦测试确认通过**

Run: `npm test -- --run tests/store/file-store.test.ts tests/security/crypto-store.test.ts`

Expected: PASS，密文不包含测试 secret。

- [ ] **Step 6: 提交此任务**

```bash
git add src/shared/types.ts server/store/file-store.ts tests/store/file-store.test.ts
git commit -m "feat: persist authenticator groups securely"
```

## Task 2: 分组与条目服务层规则

**Files:**
- Modify: `server/authenticator/service.ts`
- Modify: `tests/authenticator/service.test.ts`

**Interfaces:**
- Consumes `AuthenticatorDocumentV2` 和 `DEFAULT_GROUP_ID`。
- Produces `load(document)`, `document()`, `listGroups()`, `createGroup`, `renameGroup`, `deleteGroup`, `setGroupCollapsed`, `updateEntry`, `moveEntry` 和 `importEntries(entries, groupId)`。
- All `EntryDto` values contain `groupId`, `code` and `remaining`, never `secret`.

- [ ] **Step 1: 写入默认组保护、分组删除迁移、条目编辑/移动的失败测试**

```ts
test("forbids renaming and deleting the default group", () => {
  expect(() => service.renameGroup("default", "其他")).toThrow("default_group_protected");
  expect(() => service.deleteGroup("default")).toThrow("default_group_protected");
});

test("moves a deleted group's entries to default without exposing secrets", () => {
  service.createGroup("工作");
  service.moveEntry("a", work.id);
  service.deleteGroup(work.id);
  expect(service.listEntries()[0]).toMatchObject({ groupId: "default" });
  expect(service.listEntries()[0]).not.toHaveProperty("secret");
});

test("updates issuer account and name, and imports into a specified group", () => {
  expect(service.updateEntry("a", { name: "新名称", issuer: "系统", account: "用户" })).toMatchObject({ name: "新名称", issuer: "系统", account: "用户" });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- --run tests/authenticator/service.test.ts`

Expected: FAIL，因为现有服务没有分组 API 或 `groupId`。

- [ ] **Step 3: 实现领域规则和输入校验**

```ts
createGroup(name: string): AuthenticatorGroup { /* trim, 1..256 chars, UUID id, collapsed false */ }
deleteGroup(id: string): void { /* reject default; assert group exists; move its entries to default; remove group */ }
updateEntry(id: string, patch: EntryDisplayPatch): EntryDto { /* only name/issuer/account; every provided string 1..256 */ }
moveEntry(id: string, groupId: string): EntryDto { /* both entities must exist */ }
```

调用者传入的对象不得被复用或泄露：`load()` 深拷贝条目和分组，`document()` 返回持久化数据的深拷贝。`importEntries` 必须在修改数组前先验证目标组。

- [ ] **Step 4: 运行聚焦测试确认通过**

Run: `npm test -- --run tests/authenticator/service.test.ts`

Expected: PASS，覆盖分组 CRUD、默认保护、移组、编辑、删除和 DTO 无密钥。

- [ ] **Step 5: 提交此任务**

```bash
git add server/authenticator/service.ts tests/authenticator/service.test.ts
git commit -m "feat: manage authenticator groups and entries"
```

## Task 3: 安全的 HTTP 分组与条目接口

**Files:**
- Modify: `server/http/api.ts`
- Modify: `server/http/start.ts`
- Modify: `tests/http/api.test.ts`

**Interfaces:**
- Consumes `AuthenticatorService.document()` and `EncryptedFileStore.write(document)`.
- Produces `/api/groups` CRUD, `/api/entries/:id` display-field PATCH, `/api/entries/:id/move`, group-aware import and existing delete route.
- Returns only safe groups or `EntryDto`, using stable safe error codes.

- [ ] **Step 1: 写入未解锁拒绝所有分组写入、成功 API 流程和默认组错误码的失败测试**

```ts
test("requires an unlocked bearer session for group creation", async () => {
  const response = await request(api, "POST", "/api/groups", { name: "工作" });
  expect(response.status).toBe(401);
});

test("creates a group, imports into it, edits and moves an entry through the API", async () => {
  const group = await unlockedJson(api, "POST", "/api/groups", { name: "工作" });
  const imported = await unlockedJson(api, "POST", "/api/entries/import", { text: knownOtpUri, groupId: group.id });
  expect(imported.entries[0]).toMatchObject({ groupId: group.id });
  expect(imported.entries[0]).not.toHaveProperty("secret");
});

test("returns default_group_protected without deleting the default group", async () => {
  const result = await unlockedRequest(api, "DELETE", "/api/groups/default");
  expect(result.body).toEqual({ error: "default_group_protected" });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- --run tests/http/api.test.ts`

Expected: FAIL，因为对应路由尚不存在。

- [ ] **Step 3: 实现路由与单一持久化辅助函数**

```ts
async function persist(service: AuthenticatorService, store?: EncryptedFileStore) {
  if (store) await store.write(service.document());
}
```

严格区分 `/api/groups/:id` 与 `/api/entries/:id` 路径，`decodeURIComponent` ID 后交服务层验证。导入的 `groupId` 非字符串时作为 `invalid_group_id`，缺省时用 `default`。服务层成功后调用 `persist`，仅返回服务层安全 DTO；禁止在异常中拼接 request body。

在 `start.ts` 解锁时改为 `service.load(await store.read())`。

- [ ] **Step 4: 运行聚焦测试确认通过**

Run: `npm test -- --run tests/http/api.test.ts tests/http/security.test.ts`

Expected: PASS，所有写入都经会话保护、敏感字段仍不见于响应。

- [ ] **Step 5: 提交此任务**

```bash
git add server/http/api.ts server/http/start.ts tests/http/api.test.ts
git commit -m "feat: expose local group and entry management APIs"
```

## Task 4: 倒计时状态机

**Files:**
- Create: `src/countdown.ts`
- Create: `tests/ui/countdown.test.ts`

**Interfaces:**
- Produces `advanceCountdown(entries: EntryDto[]): { entries: EntryDto[]; refreshNeeded: boolean }`.
- Consumes only DTO-shaped entries; never accesses or stores `secret`.
- `App.vue` will call it once per second and only call `refresh()` when `refreshNeeded` transitions true.

- [ ] **Step 1: 写入每秒递减、一次性刷新标记与 HOTP 忽略的失败测试**

```ts
test("decrements TOTP remaining without requesting a refresh before zero", () => {
  expect(advanceCountdown([dto({ remaining: 2 })])).toEqual({ entries: [expect.objectContaining({ remaining: 1 })], refreshNeeded: false });
});

test("requests one refresh when a TOTP period reaches zero", () => {
  expect(advanceCountdown([dto({ remaining: 1 })]).refreshNeeded).toBe(true);
});

test("does not refresh HOTP entries", () => {
  expect(advanceCountdown([dto({ type: "hotp", remaining: 0 })]).refreshNeeded).toBe(false);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- --run tests/ui/countdown.test.ts`

Expected: FAIL，因为 `src/countdown.ts` 尚不存在。

- [ ] **Step 3: 实现纯状态机**

```ts
export function advanceCountdown(entries: EntryDto[]) {
  let refreshNeeded = false;
  const next = entries.map((entry) => {
    if (entry.type === "hotp") return entry;
    const remaining = Math.max(0, entry.remaining - 1);
    if (remaining === 0) refreshNeeded = true;
    return { ...entry, remaining };
  });
  return { entries: next, refreshNeeded };
}
```

- [ ] **Step 4: 运行聚焦测试确认通过**

Run: `npm test -- --run tests/ui/countdown.test.ts`

Expected: PASS。

- [ ] **Step 5: 提交此任务**

```bash
git add src/countdown.ts tests/ui/countdown.test.ts
git commit -m "feat: add local otp countdown state"
```

## Task 5: Vue 分组、编辑、导入与拖放界面

**Files:**
- Modify: `src/App.vue`
- Modify: `src/styles.css`
- Modify: `src/import-feedback.ts`
- Modify: `tests/ui/import-feedback.test.ts`

**Interfaces:**
- Consumes the Task 3 JSON endpoints and Task 4 `advanceCountdown`.
- Maintains only `{ groups, entries, sessionToken, UI state }`, never source URI after submission and never secrets.
- Emits confirmation via native `window.confirm` before destructive deletion or cross-group move.

- [ ] **Step 1: 写入安全错误映射的失败测试**

```ts
test("maps group protection and missing entities without server detail", () => {
  expect(importErrorMessage("default_group_protected")).toBe("默认分组不能删除或改名");
  expect(importErrorMessage("group_not_found")).toBe("目标分组不存在，请刷新后重试");
  expect(importErrorMessage("entry_not_found")).toBe("验证码条目不存在，请刷新后重试");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- --run tests/ui/import-feedback.test.ts`

Expected: FAIL，因为组和条目错误码尚未映射。

- [ ] **Step 3: 实现分组渲染与安全操作流**

具体实现：

```ts
const groups = ref<AuthenticatorGroup[]>([]);
const dragEntryId = ref<string | null>(null);
const refreshing = ref(false);

async function refresh() { /* parallel safe reads of /api/groups and /api/entries; replace both only if token still current */ }
function onDrop(groupId: string) { /* compare source group; confirm; POST /move only after confirmation */ }
```

每个分组块使用 `group.collapsed` 控制条目列表显示；切换时 `PATCH /api/groups/:id { collapsed }`。非默认组显示改名和删除；删除提示明确说明条目会移到默认组。条目编辑弹窗提供名称、系统名称、用户名和分组下拉框：保存显示字段后，若组改变则单独调用 move 接口。条目删除前确认。

导入弹窗增加分组 select 与“新建分组”小表单；创建成功后设为当前选择。导入请求提交 `{ text, groupId }`，成功或取消立刻清空文本。拖拽 `dataTransfer` 只设 `text/plain` 为条目 ID，且不允许放进原分组时产生请求。

在 `onMounted` 创建 `setInterval`；每秒调用 `advanceCountdown`，若 `refreshNeeded && !refreshing` 调一次 `refresh()`。在 `onBeforeUnmount` 和 `lock()` 中 clearInterval；锁定时清空 groups 和 entries。

- [ ] **Step 4: 运行 UI/类型构建验证**

Run: `npm test -- --run tests/ui/import-feedback.test.ts tests/ui/countdown.test.ts && npm run build`

Expected: PASS，TypeScript 检查通过。

- [ ] **Step 5: 提交此任务**

```bash
git add src/App.vue src/styles.css src/import-feedback.ts tests/ui/import-feedback.test.ts
git commit -m "feat: manage groups from authenticator UI"
```

## Task 6: 全量回归、静态安全检查与真实本机浏览器验收

**Files:**
- Modify only if verification exposes a defect; otherwise none.

**Interfaces:**
- Verifies all prior public UI/API/store contracts and no-secret invariant.

- [ ] **Step 1: 运行全部自动化验证**

Run: `npm test -- --run && npm run build && npm run security:check`

Expected: 全部测试、构建和静态安全检查通过。

- [ ] **Step 2: 审查敏感数据泄露路径**

Run: `rg -n "console\\.|secret|otpauth-migration" server src tests`

Expected: secret 仅出现在类型、加密/OTP 实现和不输出 secret 的测试夹具中；无 `console` 输出敏感值；UI 不渲染 URI 或 secret。

- [ ] **Step 3: 重启本机服务并在 Tool Hub 页面验收**

Run: `bun /Users/allen/Work/tool/tool-hub/src/cli.ts tool restart ume-authenticator`

验证：解锁后可见默认分组；创建/折叠/改名非默认组；导入选组；编辑系统名称和用户名；取消/确认拖拽；删除条目和非默认组的回迁提示；TOTP 倒计时每秒变化并在归零后刷新。

绝不通过浏览器自动输入用户的解锁口令或迁移 URI；由用户在退出浏览器注释模式后手动完成敏感输入。

- [ ] **Step 4: 提交验收中产生的必要修复**

```bash
git add server src tests
git commit -m "test: verify authenticator group workflows"
```

## Plan Self-Review

- 覆盖数据迁移、默认分组保护、服务规则、HTTP、Vue 分组交互、拖拽确认、折叠、倒计时、回归和敏感数据审查。
- 生产变更均由明确的失败测试开始；服务/API/UI 边界接口已列明。
- 不包含未决占位标记、无定义的未来接口或超出规格的云端/密钥编辑功能。
