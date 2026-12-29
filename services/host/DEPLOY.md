# 部署 Host 后端（Cloudflare）

一个 Worker 同时提供 Shell 的静态文件（`apps/shell/dist`）、`/api`（Shell 和管理后台）和 `/host/v1`（App 经 Rootstock 调用的 Host 接口）。下面以 SaaS 多租户为例；企业自有账户（单租户）的差异见第 7 节。

## 0. 前提

- 一个可用的 Rootstock 网关，并有它的 operator key。例如 `https://rootstock-bizsnap.<account>.workers.dev`。
- 一个专用于 BizSnap 的域名 `<BASE_DOMAIN>`（例如 `bizsnap.example.com`），托管在同一个 Cloudflare 账户中。每个租户使用 `<tenant>.<BASE_DOMAIN>`。
- Graft 运行域与 Shell 必须属于不同站点（例如 `https://{app}.graftrun.top`），由 Shell 配置，与本 Worker 无关。
- Node 22.22 及以上，npm 11 及以上，wrangler 4。

## 1. 创建资源

```sh
cd services/host
npx wrangler d1 create bizsnap-host          # 把输出的 database_id 写进 wrangler.jsonc（标记 (1)）
npx wrangler r2 bucket create bizsnap-packages
```

两个 Durable Object 类 `Installer`（安装任务）和 `Hub`（SSE 推送）由 `wrangler.jsonc` 中的迁移 `v1`、`v2` 在第一次部署时创建，不需要手动操作。**已部署的迁移条目不能修改或改名**，以后新增类时追加 `v3`。

## 2. 配置 `wrangler.jsonc`

| 项 | SaaS 的值 |
|---|---|
| `d1_databases[0].database_id` | 第 1 步得到的 id |
| `vars.TENANT_MODE` | `"subdomain"` |
| `vars.BASE_DOMAIN` | `"<BASE_DOMAIN>"` |
| `vars.ROOTSTOCK_URL` | Rootstock 网关地址（它同时是令牌的 issuer，部署后不要再改） |
| `vars.ISSUER_BASE` | `"https://<BASE_DOMAIN>"`：各租户断言的 issuer 为 `<ISSUER_BASE>/t/<tenant>`，登记后不要再改 |
| `vars.DEFAULT_TENANT`、`vars.PUBLIC_URL` | SaaS 下不使用，可以删掉 |
| `vars.GRAFT_RUNTIME_ORIGIN` | 应用运行的 Graft runtime 来源模板，默认 `https://{app}.graftrun.top`；自建 runtime 时改成它的模板。Shell 页面的 CSP `frame-src` 由它得出，Shell 构建时的 `VITE_GRAFT_RUNTIME` 要与它一致 |

再加上通配路由（并在 DNS 中添加一条代理的通配记录 `*`，指向任意地址，例如 AAAA `100::`）：

```jsonc
"routes": [{ "pattern": "*.<BASE_DOMAIN>/*", "zone_name": "<BASE_DOMAIN>" }]
```

`<BASE_DOMAIN>` 本身（不带子域名）不对应任何租户，请求会返回 404。

## 3. 写入 secret

```sh
npx wrangler secret put OPERATOR_KEY             # 本服务的运营 key，自己生成：openssl rand -base64 32
npx wrangler secret put ROOTSTOCK_OPERATOR_KEY   # Rootstock 的 operator key
npx wrangler secret put KEY_ENCRYPTION_KEY       # 至少 32 个字符：openssl rand -base64 48
```

`KEY_ENCRYPTION_KEY` 用来封存每个租户的签名私钥（存放在 D1 中）。**一旦丢失或更换，所有已有租户都无法再签发令牌**，必须离线妥善备份。三个值都不要提交进仓库。

## 4. 构建

在仓库根目录：

```sh
npm ci
npm run build
```

这一步会生成 `platform/bizsnap-platform/dist/bizsnap.platform.rootstock`（平台 App，作为数据模块打进 Worker）和 `apps/shell/dist`（Shell）。部署前可以先检查打包：

```sh
cd services/host && npx wrangler deploy --dry-run
```

## 5. 迁移与部署

```sh
cd services/host
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
```

## 6. 创建第一个租户

```sh
curl -X POST https://<任一租户子域名，例如 ops>.<BASE_DOMAIN>/api/operator/tenants \
  -H "authorization: Bearer $OPERATOR_KEY" -H "content-type: application/json" \
  -d '{"id":"acme","name":"Acme","admin":{"login":"admin","name":"管理员","password":"<至少 10 个字符>"}}'
```

运营接口不按子域名区分租户，任何子域名都可以调用。这个请求会依次完成：在 D1 中创建租户和管理员、生成签名密钥、在 Rootstock 登记租户（issuer、JWKS、`hostUrl = https://acme.<BASE_DOMAIN>/host/v1`、令牌 120 s）、声明 host scopes、部署平台 App。返回值中的 `platform.installed` 应为 `true`；如果是 `false`，修复后执行：

```sh
curl -X POST https://ops.<BASE_DOMAIN>/api/operator/tenants/acme/platform -H "authorization: Bearer $OPERATOR_KEY"
```

检查：

1. 打开 `https://acme.<BASE_DOMAIN>/`，应显示 Shell 的登录页。
2. `curl https://acme.<BASE_DOMAIN>/api/auth/session` 应返回 `401 E_UNAUTHENTICATED`。
3. 用管理员登录后，在“App 管理”中上传一个 `.bizsnap` 包并安装。

## 7. 企业自有账户（单租户）

与 SaaS 的不同：

- `TENANT_MODE: "single"`，`DEFAULT_TENANT: "<租户 id>"`，`PUBLIC_URL: "https://erp.example.com"`，`ISSUER_BASE` 通常与 `PUBLIC_URL` 相同。
- 路由改为自定义域名：`"routes": [{ "pattern": "erp.example.com", "custom_domain": true }]`。
- 第 6 步只做一次，`id` 必须等于 `DEFAULT_TENANT`。
- Rootstock 可以是企业自己账户中的另一个 Worker（`rootstock deploy-cloudflare`）。两个 Worker 在同一账户时，可以把 `ROOTSTOCK` 配成服务绑定（`"services": [{ "binding": "ROOTSTOCK", "service": "<rootstock worker 名>" }]`），绕过 workers.dev 之间的公网请求。`ROOTSTOCK_URL` 仍需填写，它是令牌的 issuer。

## 8. 升级

```sh
git pull && npm ci && npm run build
cd services/host
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
# 平台 App 有新版本时，对每个租户执行一次（包没有变化时不会产生新部署）：
curl -s https://ops.<BASE_DOMAIN>/api/operator/tenants -H "authorization: Bearer $OPERATOR_KEY" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>JSON.parse(s).items.forEach(t=>console.log(t.id)))' \
  | while read t; do curl -s -X POST "https://ops.<BASE_DOMAIN>/api/operator/tenants/$t/platform" -H "authorization: Bearer $OPERATOR_KEY"; echo; done
```

只追加的 D1 迁移与旧代码兼容，所以先执行迁移、再部署。回退 Worker 用 `wrangler rollback`，但 D1 迁移不会随之回退。

## 9. 备份与运维

- D1 自带 Time Travel（30 天内可以恢复到任意时间点）：`npx wrangler d1 time-travel restore bizsnap-host --timestamp <ISO>`。
- R2 中的包可以重新上传，丢失后不影响已安装 App 的运行；Catalog 中的 `.graft` 也存放在这里，丢失后客户端会同步失败，需要重新上传包。
- 业务数据都在 Rootstock 中，按 Rootstock 的运维文档备份。
- 日志：`npx wrangler tail`。未处理的异常会带上 requestId 打印，与错误响应中的 `requestId` 对应。
