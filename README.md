# ume-authenticator

在 macOS 本机管理 TOTP 和 HOTP 验证码。网页、MCP 和命令行共用同一份本地加密库，数据密钥由当前用户的 Keychain 保存。

## 安装和启动

需要 Node.js 22 或更新版本。在 `ume-authenticator` 项目目录执行：

```bash
npm ci
npm run build
```

通过 Tool Hub 管理时，启动 `ume-authenticator`，再打开它的网页。也可以在项目目录运行 `npm run server`。默认地址为 `http://127.0.0.1:60080/`，可通过 `UME_AUTHENTICATOR_PORT` 修改端口。

## 授权 Coding Agent 读取指定账号

1. 打开网页，输入应用解锁口令，点击 **MCP 接入**。
2. 在 **验证码条目** 下拉框中，通过名称、服务、用户名和分组找到目标。如果列表为空，先导入需要授权的条目。
3. 输入一个便于记忆的 **MCP 别名**，例如 `work-vpn`，点击 **授权**。`work-vpn` 由你自定义，只会指向你选中的那一条。
4. 按下面任选一种方式注册。新建 Agent 会话后，可以说「用 `ume-authenticator` 读取 `work-vpn` 的当前验证码」。工具 `get_code` 接收 `{"alias":"work-vpn"}`，返回验证码、类型和剩余秒数。HOTP 使用已保存的计数器，剩余秒数为 `null`。

HTTP 和 stdio 共用别名。授权会跨会话保留，可在 **MCP 接入** 中点击 **撤销**。工具结果会进入 Agent 上下文，也可能保存在会话记录中。

### 批量授权

在 **MCP 接入 → 批量授权** 中，按项目名称、环境、用户名或分组筛选，勾选要授权的条目。切换筛选条件时会保留已勾选的条目。每条记录填写一个不同的别名，再点击 **授权所选**。

以 umebot 管理控制台为例，勾选 `admin` 和 `zhoulun` 在测试、灰度、生产环境的六条记录。可以用以下命名区分环境：

| 环境 | admin | zhoulun |
| --- | --- | --- |
| 测试 | `umebot-test-admin` | `umebot-test-zhoulun` |
| 灰度 | `umebot-staging-admin` | `umebot-staging-zhoulun` |
| 生产 | `umebot-prod-admin` | `umebot-prod-zhoulun` |

批量操作会保留已有绑定。若过程中失败，页面会报告已确认的数量，剩余条目保留在选择中，可调整后重试。`umebot-` 前缀用于区分条目。所有接入同一个 MCP 的客户端都可以调用这些授权别名，包括生产条目。

### 通过 Tool Hub 的 Web 服务接入（Streamable HTTP）

保持 Tool Hub 中的 `ume-authenticator` 正在运行。网页中的 **MCP 接入** 会显示实际端点，默认是 `http://127.0.0.1:60080/mcp`。

1. 点击 **生成或轮换 HTTP 令牌**，复制新令牌。轮换后旧令牌立即失效，服务器只保存令牌摘要。
2. 在 macOS 默认的 zsh 终端运行下面的命令。出现提示时粘贴令牌并按回车，然后从同一个终端启动 `codex`。如果使用通过其他方式启动的客户端，需要把环境变量注入该客户端的启动环境。

```zsh
read -rs 'UME_AUTHENTICATOR_MCP_TOKEN?粘贴 HTTP 令牌后回车：'
export UME_AUTHENTICATOR_MCP_TOKEN
codex mcp add ume-authenticator-http \
  --url http://127.0.0.1:60080/mcp \
  --bearer-token-env-var UME_AUTHENTICATOR_MCP_TOKEN
codex
```

其他 Coding Agent 请选择 **Streamable HTTP**，使用网页所示端点，并设置请求头 `Authorization: Bearer <令牌>`。HTTP MCP 仅监听本机。页面锁定后，已经授权的 Agent 仍可使用自己的凭据读取验证码，停用某条授权请撤销其别名。

### 通过本机 stdio 接入

在项目目录打包并安装。Agent 会自动启动 MCP 子进程，之后可以关闭 Web 服务。

```bash
npm pack
npm install -g ./ume-authenticator-0.1.0.tgz
codex mcp add ume-authenticator -- ume-authenticator-mcp serve
```

其他 Coding Agent 请选择 **stdio**，启动命令填 `ume-authenticator-mcp`，参数填 `serve`。如果桌面客户端找不到命令，使用 `command -v ume-authenticator-mcp` 返回的绝对路径。

维护者可以用 `npm publish` 发布同样的 MCP 包。

## 用终端授权和查看账号

在项目目录运行 `npm run mcp -- list-entries`。如果当前在其他目录，可通过 `--prefix` 指向包含 `package.json` 的 `ume-authenticator` 项目目录：

```bash
npm --prefix /path/to/ume-authenticator run mcp -- list-entries
```

输入应用解锁口令后，终端会列出条目的 `name`、`issuer`（服务名称）、`account`（用户名）、`group` 和 `id`。找到目标账号后，复制该条目的 `id`。将下列第一条命令里的 `ENTRY_ID` 替换成刚复制的实际 ID；第二、三条命令分别用于撤销授权和生成新的 HTTP 令牌。

```bash
npm --prefix /path/to/ume-authenticator run mcp -- allow work-vpn 'ENTRY_ID'
npm --prefix /path/to/ume-authenticator run mcp -- revoke work-vpn
npm --prefix /path/to/ume-authenticator run mcp -- rotate-http-token
```

如果已安装 npm 包，也可以使用 `ume-authenticator-mcp` 加相同的子命令。

## 升级

- **Tool Hub 的 Web / HTTP MCP**。更新项目源码，运行 `npm ci` 和 `npm run build`，再执行 `tool-hub tool restart ume-authenticator`。
- **指向源码构建产物的 stdio**。更新源码，运行 `npm ci` 和 `npm run build:mcp`，再重新打开客户端会话。
- **通过 npm 包安装的 stdio**。安装新版本，或重新运行 `npm pack` 并用 `npm install -g` 安装新的 `.tgz`，随后重新打开客户端会话。

升级会继续使用现有条目、别名和 HTTP 令牌。
