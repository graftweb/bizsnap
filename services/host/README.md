# @bizsnap/host

BizSnap 的 Host 后端：本地账户、会话、租户、角色与 RBAC、用户授权、Rootstock 令牌，以及（后续）包目录、安装编排、实时推送和给 App 的 Host 接口。运行在 Cloudflare Workers 上（Hono + D1）。HTTP 接口见 [API.md](API.md)。

## 本地开发

最简单的方式：在仓库根目录运行 `npm run dev:full`，它会同时启动 Rootstock、本服务和 Shell，并创建租户 `dev`（见根目录 README）。下面是单独运行本服务的步骤。

需要一个 Rootstock 网关。在 rootstock 仓库里：

```sh
ROOTSTOCK_OPERATOR_KEY=<rootstock 运营 key> rootstock serve --port 8787 --single-process
```

然后在本目录：

```sh
cat > .dev.vars <<'EOF'
OPERATOR_KEY=<本服务的运营 key>
ROOTSTOCK_OPERATOR_KEY=<rootstock 运营 key>
KEY_ENCRYPTION_KEY=<至少 32 个字符>
EOF
npx wrangler d1 migrations apply DB --local
npm run dev            # http://localhost:8790
```

先在仓库根目录运行 `npm run build`：Worker 引用的工作区包（`@bizsnap/manifest`、`@bizsnap/sdk`）用的是它们的 `dist`。

创建租户和第一个管理员（同时在 Rootstock 登记租户、声明 host scopes）：

```sh
curl -X POST localhost:8790/api/operator/tenants \
  -H "authorization: Bearer <本服务的运营 key>" -H "content-type: application/json" \
  -d '{"id":"dev","name":"Dev","admin":{"login":"admin","name":"Admin","password":"<至少 10 个字符>"}}'
```

开发模式（`TENANT_MODE=header`）下，租户取请求头 `X-BizSnap-Tenant`，缺省为 `DEFAULT_TENANT`。Shell 由 Vite 在另一个端口提供时，把它的 origin 写进 `SHELL_ORIGINS`（逗号分隔），否则写请求会被 CSRF 检查拒绝。

Shell 的页面（`index.html` 及 SPA 回退）经 Worker 返回时带上安全响应头（CSP、COOP/CORP、Permissions-Policy、HSTS，见 `src/shell-headers.ts`），`/assets/*` 直接由静态资源提供。CSP 的 `frame-src` 取自 `GRAFT_RUNTIME_ORIGIN`。

## 部署

1. `wrangler d1 create bizsnap-host`，把 id 写进 `wrangler.jsonc`；`wrangler r2 bucket create bizsnap-packages`。安装任务由 Durable Object `Installer`（每个租户一个）在 alarm 中执行，`wrangler.jsonc` 已经声明了它。
2. 设置 `TENANT_MODE`、`BASE_DOMAIN`（SaaS）或 `PUBLIC_URL`（单租户）、`ROOTSTOCK_URL`、`ISSUER_BASE`。
3. `wrangler secret put` 写入 `OPERATOR_KEY`、`ROOTSTOCK_OPERATOR_KEY`、`KEY_ENCRYPTION_KEY`。`KEY_ENCRYPTION_KEY` 用来封存各租户的签名私钥，丢失后所有租户都要重新登记，务必备份。
4. `wrangler d1 migrations apply DB --remote`，然后 `wrangler deploy`。

## 测试

`npm test`（仓库根目录）。测试在 Node 里运行：D1 由 `node:sqlite` 模拟（`test/d1.ts`），Rootstock 由一个记录调用的替身代替（`test/rootstock-stub.ts`）。
