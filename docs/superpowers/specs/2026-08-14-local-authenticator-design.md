# ume-authenticator 本地验证码工具设计

## 目标

构建一个仅供个人使用的 macOS 本地验证码工具。用户通过浏览器页面访问本机服务，完成 TOTP/HOTP 条目导入、命名、查询当前验证码、锁定与本地加密备份。工具不接入 Google 账号、不使用云同步、不自动填充网页、不向第三方网络服务发送验证码或密钥。

## 非目标

- 不实现 Google Authenticator 云端同步。
- 不实现浏览器插件、网页注入、自动填充或剪贴板复制。
- 不实现远程访问、多用户、团队共享或账号体系。
- 不承诺将验证码条目作为 iCloud“密码”App 的原生密码项目展示。
- 不把验证码明文或 TOTP secret 写入 macOS Keychain；Keychain 只保存应用级随机数据密钥。

## 推荐架构

采用单机 Node.js/TypeScript 后端 + Vue/TypeScript 前端：

```text
浏览器
  │ http://127.0.0.1:<随机端口>
  ▼
Node/TS 本机服务
  ├─ 静态服务：Vue 构建产物
  ├─ API：导入、查询、锁定、备份
  ├─ 加密存储：本地文件或 SQLite/JSON 容器
  └─ macOS Keychain：应用级随机数据密钥
```

### 后端

- 使用 Node.js 内置 `node:http` 与 `node:crypto`，减少 Web 框架和传递依赖。
- 只绑定 `127.0.0.1`，默认不支持局域网访问。
- 启动时生成随机端口和随机会话令牌；前端由后端同源提供，API 请求必须携带会话令牌。
- 所有请求限制 `Content-Type`、请求体大小和 JSON 深度；未知路由返回 404。
- 不记录请求体、secret、验证码、Keychain 值；日志只记录启动、锁定、失败类型和时间。
- 不使用 WebSocket、Service Worker、远程脚本或外部 API。

### 前端

- 使用 Vue 3 + Vite + TypeScript。
- 页面包含：解锁页、条目列表、导入对话框、条目编辑/命名、备份/恢复、锁定按钮。
- 页面不持有长期主密钥；验证码由后端在解锁会话中计算并返回。
- 不提供自动填充、不扫描网页、不申请摄像头权限、不主动访问剪贴板。
- 使用安全文本节点渲染发行方/名称，禁止 `v-html`。

## 数据与加密设计

### Keychain

首次启动时生成 32 字节随机数据密钥 DEK，并通过参数数组调用 macOS `security` 命令写入 Keychain generic password：

- service：固定字符串 `ume-authenticator`
- account：当前 macOS 用户名的不可逆稳定标识
- value：DEK 的 base64 编码

调用使用 `child_process.spawnFile`/参数数组，禁止 shell 拼接，禁止把密钥放入命令行字符串或日志。读取失败时服务保持锁定，不降级到明文。

Keychain 的职责是保护 DEK；它不保存每个 TOTP secret，也不保存当前验证码。是否会在 macOS“密码”App中可见取决于系统版本和 Keychain UI，不能作为功能契约。

### 本地数据文件

默认位置：

`~/Library/Application Support/ume-authenticator/v1/store.enc`

文件结构为版本化 JSON 信封，示意：

```json
{
  "format": "ume-authenticator/v1",
  "cipher": "aes-256-gcm",
  "nonce": "base64",
  "tag": "base64",
  "ciphertext": "base64"
}
```

明文载荷只在内存中短暂存在，包含条目名称、issuer、account、type、algorithm、digits、period、counter 和 secret。文件权限创建为 `0600`，父目录为 `0700`；写入采用临时文件 + `rename`，避免半写文件。

### 口令与锁定

- 应用启动默认锁定。
- 首次初始化要求设置本地解锁口令；口令不写入文件或 Keychain。
- 使用 Node `scrypt`/`argon2` 派生会话密钥，对存储文件执行 AES-256-GCM。
- 解锁后仅在后端内存保存派生密钥和条目；前端只接收当前验证码与非敏感元数据。
- 锁定、自动锁定、服务退出时清除后端内存中的条目和派生密钥。
- 默认空闲 10 分钟自动锁定；支持手动立即锁定。

## 导入协议

支持三种输入：

1. 单条 `otpauth://totp/...`。
2. 单条 `otpauth://hotp/...`。
3. Google Authenticator 导出的 `otpauth-migration://` URI 文本/二维码解码结果。

迁移数据仅在本机解析，解析后立即转换成内部条目；不保留原始二维码文本或导入文件副本。导入前展示条目数量和名称，要求用户确认后写入。

严格校验：secret 的 Base32/hex 格式、issuer/account 长度、algorithm 白名单、digits 只能为 6/8、TOTP period 为正整数、HOTP counter 为非负整数。重复条目以明确提示处理，不静默覆盖。

## API 边界

- `GET /api/health`：仅返回锁定状态和版本，不返回条目。
- `POST /api/session/unlock`：提交口令；成功后返回短期会话令牌。
- `POST /api/session/lock`：立即清除解锁会话。
- `GET /api/entries`：返回名称、发行方、账号和当前验证码；不返回 secret。
- `POST /api/entries/import`：提交已解析或可解析的导入文本。
- `PATCH /api/entries/:id`：仅允许修改名称、issuer、account 等元数据。
- `DELETE /api/entries/:id`：删除条目并原子保存。
- `POST /api/backup/export`：生成本地加密备份文件，不上传。
- `POST /api/backup/import`：从用户选择的本地文件恢复，恢复前显示摘要并要求确认。

所有除 health/unlock 外的接口要求同源、会话令牌和已解锁状态。错误响应使用稳定错误码，不包含 secret、口令、路径中的用户名或第三方响应原文。

## 备份策略

第一版实现“本地加密备份文件 + Keychain DEK”：

- 备份文件仍由用户选择保存位置，扩展名 `.ume.enc`。
- 文件中只有 AES-GCM 信封，不包含可直接生成验证码的明文 secret。
- 恢复默认只允许在同一台 Mac、同一用户 Keychain 中进行；如需迁移设备，后续增加用户主动输入备份口令的可移植模式。
- 不自动创建云备份、不调用 iCloud/Google Drive/Dropbox/OneDrive API。

## 安全威胁与控制

| 威胁 | 控制 |
|---|---|
| 同机其他网页向本地服务请求 | 随机端口、随机会话令牌、严格 CORS/Origin 校验、无匿名条目接口 |
| 局域网访问 | 只绑定 loopback；启动日志显示监听地址并拒绝外部 Host |
| 本地文件被复制 | AES-256-GCM、0600 权限、Keychain 保存 DEK |
| 服务崩溃造成明文日志 | 禁止记录 secret/验证码；统一错误码；异常处理清理内存引用 |
| 恶意导入内容 | 长度/格式/枚举校验；不执行导入文本；不渲染 HTML |
| XSS 读取页面上的验证码 | Vue 默认转义、CSP `script-src 'self'`、不使用 `v-html` |
| 解锁状态滥用 | 10 分钟自动锁定、手动锁定、每次请求验证会话令牌 |
| Keychain 命令注入 | `spawnFile` 参数数组；固定 service/account；禁止 shell |

## 验收标准

### 功能

- 可导入 `otpauth://` 和 Google migration URI。
- 可为每个条目设置自定义名称并搜索。
- 解锁后能显示正确的当前 TOTP；HOTP 计数器按规则递增。
- 锁定后 API 不返回验证码，页面不显示 secret。
- 可导出并恢复本地加密备份。

### 安全

- 运行时网络请求仅允许本机页面资源；测试中无外部 DNS/HTTP 请求。
- `rg`/构建产物审查确认没有云 API、远程脚本、自动填充和浏览器插件权限。
- 数据文件和备份文件中不存在明文 secret；错误日志和响应中不存在 secret/验证码/口令。
- 服务监听地址为 `127.0.0.1`，从局域网地址无法连接。
- Keychain 读取失败时不降级、不生成明文存储。

### 测试

- TOTP RFC 6238 固定向量测试。
- 导入解析与恶意输入测试。
- 加密/解密、篡改检测、原子写入测试。
- API 未授权、错误 Origin、过期会话和自动锁定测试。
- Vue 页面冒烟测试：导入、命名、搜索、锁定、恢复。
- macOS 集成测试：Keychain 新建、读取、更新、删除；CI 中跳过但本机验收必须执行。

## 实施顺序

1. 初始化 Vite Vue + Node TypeScript 单仓项目和安全默认配置。
2. 先实现加密存储、Keychain 适配器、TOTP 计算和导入解析的单元测试。
3. 实现本机 HTTP API、会话/锁定和备份恢复。
4. 实现 Vue 页面与错误状态。
5. 执行网络出口、文件权限、日志脱敏和浏览器交互验收。

