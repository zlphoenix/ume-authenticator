# Ume Authenticator 条目编辑、分组与倒计时刷新设计

## 目标

在保持本机运行、密钥只进加密存储、接口不返回 secret 的前提下，增加：

1. 编辑验证码条目的系统名称（issuer）和用户名（account），并删除条目。
2. 分组 CRUD、导入时选组、组间移动和拖拽移动确认。
3. 分组折叠/展开。
4. 前端本地倒计时；仅在周期边界重新请求验证码，避免每秒请求或持续生成。

默认分组始终存在且禁止删除；所有没有明确分组的历史条目和新导入条目都归入默认分组。

## 不变量与安全边界

- 服务仍只监听 `127.0.0.1`。
- `OtpEntry.secret` 只存在于服务内存和 AES-256-GCM 加密文件中；DTO、日志、错误响应、拖拽数据和前端持久化状态均不包含 secret。
- 条目编辑只允许修改 `name`、`issuer`、`account`；不提供修改 secret 的接口，避免把编辑功能变成密钥替换通道。
- 分组删除是原子操作：非默认分组删除前，其条目先移动到默认分组；默认分组删除请求返回稳定错误码 `default_group_protected`。
- 默认分组使用稳定 ID（`default`），名称固定为“默认分组”，不可重命名，确保迁移和删除策略始终可判定。
- 移动条目只携带条目 ID 和目标分组 ID；拖拽事件不携带验证码、URI 或 secret。
- 所有写操作要求已解锁会话，并在服务端重新校验名称、issuer、account、groupId 的长度和存在性。

## 数据模型与迁移

加密文件从裸数组升级为版本化文档：

```ts
interface AuthenticatorDocumentV2 {
  version: 2;
  groups: AuthenticatorGroup[];
  entries: OtpEntry[];
}

interface AuthenticatorGroup {
  id: string;
  name: string;
  collapsed: boolean;
}

interface OtpEntry {
  // existing fields remain unchanged
  id: string;
  name: string;
  issuer: string;
  account: string;
  secret: string;
  type: "totp" | "hotp";
  algorithm: "SHA1" | "SHA256" | "SHA512";
  digits: 6 | 8;
  period?: number;
  counter?: number;
  groupId: string;
}
```

`EncryptedFileStore.read()` 必须兼容旧的 `OtpEntry[]`：读取到数组时创建 `default` 分组，为每个条目补 `groupId: "default"`，随后下一次写入使用 V2 文档。读取到未知版本、缺失默认分组或条目引用不存在的分组时拒绝加载并返回 `store_read_failed`，不能静默丢失条目。

折叠状态是非敏感 UI 状态，可随文档保存；服务启动时默认分组展开，新建分组展开。

## 服务层接口

`AuthenticatorService` 负责不含 HTTP 的领域规则，并提供：

- `listGroups(): AuthenticatorGroup[]`
- `createGroup(name: string): AuthenticatorGroup`
- `renameGroup(id: string, name: string): AuthenticatorGroup`（`default` 返回 `default_group_protected`）
- `deleteGroup(id: string): void`（`default` 返回 `default_group_protected`；其他组内条目原子移动到 `default` 后删除）
- `setGroupCollapsed(id: string, collapsed: boolean): AuthenticatorGroup`
- `importEntries(entries: ParsedOtpEntry[], groupId: string): EntryDto[]`
- `updateEntry(id: string, patch: { name?: string; issuer?: string; account?: string }): EntryDto`
- `moveEntry(id: string, groupId: string): EntryDto`
- `deleteEntry(id: string): void`

`EntryDto` 增加 `groupId`，继续排除 `secret`。列表接口返回按分组可直接渲染的条目数据，或返回独立的 `groups` 与 `entries` 两个集合；本设计采用后者，避免重复传输分组元数据。

## HTTP API

保留现有健康检查、解锁、锁定和导入能力，增加或调整以下本机接口：

- `GET /api/groups`：返回分组列表及折叠状态。
- `POST /api/groups` `{ name }`：创建分组。
- `PATCH /api/groups/:id` `{ name?, collapsed? }`：改名或更新折叠状态；默认分组不可改名。
- `DELETE /api/groups/:id`：删除非默认分组，并将条目移动到默认分组。
- `GET /api/entries`：返回不含 secret 的条目 DTO，包含 `groupId`、`code`、`remaining`。
- `POST /api/entries/import` `{ text, groupId }`：导入到指定分组；`groupId` 缺省时使用默认分组。导入响应不返回原始文本。
- `PATCH /api/entries/:id` `{ name?, issuer?, account? }`：编辑显示字段。
- `POST /api/entries/:id/move` `{ groupId }`：移动到目标分组。
- `DELETE /api/entries/:id`：删除条目。

所有写接口成功后立即写入加密文档；服务层先完成完整校验，再一次性更新内存和磁盘，失败时保持原状态。

## 前端交互

- 顶部保留搜索、导入、锁定；增加“分组管理”入口。
- 每个分组显示名称、条目数量、展开/折叠按钮；默认分组不显示删除和改名操作。
- 非默认分组提供改名、删除；删除前确认，确认后提示条目已移入默认分组。
- 每个条目提供编辑和删除入口。编辑弹窗包含系统名称、用户名和分组选择；保存后刷新该条目 DTO。删除必须二次确认。
- 导入弹窗提供分组下拉框及“新建分组”；新建成功后自动选中新分组，再提交导入。
- 条目卡片设置 `draggable=true`，拖拽数据只写入条目 ID。分组标题/容器作为 drop target；放入其他组时弹出确认，取消则恢复原组，确认后调用移动接口并更新本地集合。
- 分组折叠/展开调用 `PATCH /api/groups/:id` 保存状态；页面锁定时清除条目和分组数据。
- 编辑、删除、移动和分组操作的错误只显示安全错误映射，不展示服务端原文、路径或密钥。

## 倒计时与验证码刷新

服务端 `GET /api/entries` 仍按请求时刻计算 `code` 和 `remaining`。前端不在每秒调用接口：

1. 收到条目后每秒将内存中的 `remaining` 减一，仅更新显示。
2. TOTP 条目的倒计时到 0 时，统一触发一次 `GET /api/entries`，用新 code 和新 remaining 替换当前列表。
3. HOTP 的 remaining 始终为 0，不自动刷新。
4. 页面锁定、组件卸载或请求进行中时停止/合并计时器，避免重复请求和旧响应覆盖新状态。
5. 倒计时只影响显示；验证码生成仍在本机 Node 服务中执行。

## 测试与验收

- 数据迁移：旧数组首次读取后归入默认分组；V2 文档读写保持 groupId 和 collapsed；无效引用拒绝加载。
- 服务层：编辑 issuer/account/name、删除条目、创建/改名/删除分组、默认分组保护、删除分组时原子移动、跨组移动、导入指定分组。
- API：所有新路由的锁定鉴权、字段校验、成功持久化和错误码；响应和日志不包含 secret、URI 或验证码以外的敏感数据。
- UI：分组折叠、编辑、删除确认、导入选组/新建组、拖拽移动确认和取消、倒计时边界只触发一次刷新。
- 回归：现有 Google migration 导入、构建、完整测试和 `security:check` 必须继续通过。

## 明确不做

- 不提供在线同步、云端备份或 Google 账号连接。
- 不支持在编辑弹窗中查看、复制或替换 secret。
- 不自动刷新 HOTP，也不通过浏览器插件或 Electron 增加自动填充。
