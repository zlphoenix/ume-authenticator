# ume-authenticator

个人使用的本地验证码工具：Vue + TypeScript 页面、Node/TypeScript 本机服务。

安全边界：仅绑定 `127.0.0.1`；不使用云 API；不加载远程脚本；不做网页自动填充；页面只显示名称和当前验证码；TOTP secret 由后端持有。

开发：

```bash
npm install
npm run build
npm run server
```

服务启动后访问终端输出的 `http://127.0.0.1:<port>` 地址。
