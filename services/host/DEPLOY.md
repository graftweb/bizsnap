# 部署 Host 后端（Cloudflare）

一个 Worker 同时提供 Shell 的静态文件（`apps/shell/dist`）、`/api`（Shell 和管理后台）和 `/host/v1`（App 经 Rootstock 调用的 Host 接口）。下面以 SaaS 多租户为例；企业自有账户（单租户）的差异见第 7 节。

## 自动部署（推荐）

仓库根目录的 `scripts/deploy.mjs` 把下面第 1–5 步和第 8 步做成一条命令，`scripts/smoke.mjs` 做端到端冒烟。两者都可以只靠环境变量运行，反复执行也安全：已经存在的 D1、R2 和 secret 会保留。

```sh
export CLOUDFLARE_API_TOKEN=…            # 或者先 npx wrangler login
export CLOUDFLARE_ACCOUNT_ID=…
export BIZSNAP_BASE_DOMAIN=bizsnap.example.com
export BIZSNAP_ROOTSTOCK_URL=https://rootstock-bizsnap.<account>.workers.dev
export OPERATOR_KEY=… ROOTSTOCK_OPERATOR_KEY=… KEY_ENCRYPTION_KEY=…   # 见第 3 节

npm run deploy -- --env prod --dry-run   # 只解析配置并打包，不做任何改动
npm run deploy -- --env prod             # 创建缺少的资源 → 构建 → 远程迁移 → 部署 → 更新各租户的平台 App → 只读检查
npm run deploy -- --env prod --check     # 只做只读检查
npm run smoke -- --env prod              # 建测试租户 → 登录 → 安装 fullstack 模板 → 调用后端 → 卸载 → 删除租户
```

`--env` 是部署的名字（小写字母、数字、连字符），用于缺省的资源名和配置文件 `.deploy/<名字>.json`（不入库，可以用 `--config <文件>` 指定别的）。配置文件里的每一项都可以用环境变量覆盖：

| 配置项 | 环境变量 | 缺省值与说明 |
|---|---|---|
| `accountId` | `CLOUDFLARE_ACCOUNT_ID` | wrangler 登录账户只有一个时可以省略 |
| `workerName` | `BIZSNAP_WORKER_NAME` | `bizsnap-host-<名字>` |
| `d1Name` | `BIZSNAP_D1_NAME` | 与 Worker 同名 |
| `r2Bucket` | `BIZSNAP_R2_BUCKET` | `<Worker 名>-packages` |
| `tenantMode` | `BIZSNAP_TENANT_MODE` | 有 `baseDomain` 时为 `subdomain`，否则为 `single`；`header` 只用于预发布，见下文 |
| `baseDomain` | `BIZSNAP_BASE_DOMAIN` | SaaS 的根域名；生成通配路由 `*.<baseDomain>/*` |
| `zoneName` | `BIZSNAP_ZONE_NAME` | 缺省等于 `baseDomain` |
| `defaultTenant` | `BIZSNAP_DEFAULT_TENANT` | 单租户（及预发布）的缺省租户 id |
| `publicUrl` | `BIZSNAP_PUBLIC_URL` | 单租户的 Shell 地址：`*.workers.dev` 地址（必须是这个 Worker 的）不加路由，其他域名作为 Worker 的自定义域名 |
| `rootstockUrl` | `BIZSNAP_ROOTSTOCK_URL` | 必填，https |
| `rootstockService` | `BIZSNAP_ROOTSTOCK_SERVICE` | Rootstock 与 Host 在同一账户时必填：Rootstock 的 Worker 名，作为服务绑定 `ROOTSTOCK`（见“Host 与 Rootstock 在同一 Cloudflare 账户时”） |
| `issuerBase` | `BIZSNAP_ISSUER_BASE` | SaaS 为 `https://<baseDomain>`，单租户为 `publicUrl`；登记租户后不要再改 |
| `graftRuntimeOrigin` | `BIZSNAP_GRAFT_RUNTIME_ORIGIN` | 缺省 `https://{app}.graftrun.top`；同时写入 Worker 的 `GRAFT_RUNTIME_ORIGIN` 和构建 Shell 时的 `VITE_GRAFT_RUNTIME` |
| `vars` | `BIZSNAP_VARS`（JSON） | 额外的 Worker 变量 |

脚本根据 `wrangler.jsonc` 生成 `services/host/wrangler.deploy-<名字>.json`（不入库），填入资源名、D1 id、变量和路由，之后的 wrangler 命令都用它；Durable Object 的迁移随部署执行。

secret 只从同名环境变量读取，不会打印，经临时文件（权限 600，部署后删除）随 `wrangler deploy --secrets-file` 上传：

- Worker 上还没有的 secret 必须提供，否则在部署前报错。
- 已有的 secret 保持不变；加 `--update-secrets` 时用环境变量替换 `OPERATOR_KEY` 和 `ROOTSTOCK_OPERATOR_KEY`。
- `KEY_ENCRYPTION_KEY` 一旦写入就不会被脚本替换（见第 3 节）。

没有 `OPERATOR_KEY` 环境变量时，脚本跳过"更新各租户的平台 App"和需要运营 key 的检查。只读检查包括：`GET /api/health`、Shell 首页、`GET /api/operator/health`（D1、R2、Rootstock 及其 operator key），以及每个租户的平台 App 是否为这个构建自带的版本、租户的 `/api/catalog` 是否返回 401（租户解析和 API 正常）。

`npm run smoke` 需要 `OPERATOR_KEY`，支持 SaaS（`subdomain`）部署和下面的预发布部署；单租户部署无法再建测试租户，请用 `--check`。

### 预发布：header 模式

在自有域名到位之前，可以把 Worker 部署到 workers.dev 上做预发布验证，同时让冒烟测试建临时租户：`tenantMode: "header"` 时，请求用 `X-BizSnap-Tenant` 头选择租户，不带这个头的请求（浏览器里的 Shell）使用 `defaultTenant`。

```sh
export BIZSNAP_TENANT_MODE=header BIZSNAP_DEFAULT_TENANT=demo
export BIZSNAP_PUBLIC_URL=https://bizsnap-host-staging.<account>.workers.dev
export BIZSNAP_ROOTSTOCK_URL=https://rootstock-bizsnap.<account>.workers.dev
npm run deploy -- --env staging
npm run smoke -- --env staging
```

**只用于预发布，不要用于正式环境**：调用方可以自己挑选租户（各租户的会话和令牌仍然互相隔离），而且所有租户共用一个来源。为此：

- 脚本拒绝名为 `prod` 或 `production` 的部署使用 header 模式，并为预发布部署写入 `ALLOW_HEADER_TENANT=1`。
- Worker 在 header 模式下，只有 `ALLOW_HEADER_TENANT=1` 或请求发往 localhost（本地开发）时才工作，否则所有接口都返回 `500 E_CONFIG`，误配置的正式环境不会悄悄接受这个头。
- 预发布中的租户（包括 `defaultTenant`）需要用运营接口创建（第 6 节，地址用 `BIZSNAP_PUBLIC_URL`）；转到正式环境时另行部署，不要复用预发布的 D1。本地用 `npm run smoke -- --dev` 对 `npm run dev:full` 的环境执行。失败时脚本仍会删除测试租户；加 `--keep` 保留它以便排查。

下面是脚本所做步骤的手动版本。

## 0. 前提

- 一个可用的 Rootstock 网关，并有它的 operator key。例如 `https://rootstock-bizsnap.<account>.workers.dev`。
- 一个专用于 BizSnap 的域名 `<BASE_DOMAIN>`（例如 `bizsnap.example.com`），托管在同一个 Cloudflare 账户中。每个租户使用 `<tenant>.<BASE_DOMAIN>`。
- Graft 运行域与 Shell 必须属于不同站点（例如 `https://{app}.graftrun.top`），由 Shell 配置，与本 Worker 无关。
- Node 22.22 及以上，npm 11 及以上，wrangler 4。

### Host 与 Rootstock 在同一 Cloudflare 账户时

Cloudflare 不允许一个 Worker 用 `fetch` 访问同一账户中另一个 Worker 的 `*.workers.dev` 地址（错误 1042，表现为 404）。两个方向都要处理：

- **Host → Rootstock**（换取令牌、管理接口、部署平台 App、日志与指标代理、运营接口）：配置服务绑定 `ROOTSTOCK`（自动部署时设 `BIZSNAP_ROOTSTOCK_SERVICE=<Rootstock 的 Worker 名>`，手动部署见第 7 节）。有绑定时 Host 的所有服务端请求都经 `env.ROOTSTOCK.fetch` 发出，地址仍按 `ROOTSTOCK_URL` 拼接；浏览器照旧直连网关。`GET /api/operator/health` 的 `rootstockVia` 显示实际走的是哪条路。
- **Rootstock → Host**：Rootstock 不取 Host 的 JWKS（登记租户时公钥是内联的），但 App 经 `env.RS.host()` 调用 `/host/v1`（用户目录、组织单元、平台 App 的推送）时，Rootstock 直接请求登记的 `hostUrl`，没有服务绑定可用。所以 **Host 必须使用自定义域名，或者部署在与 Rootstock 不同账户的 workers.dev 下**。同账户 workers.dev 上的预发布中，这些 Host 接口会失败（例如通知推送），其余功能不受影响。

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

运营接口不按子域名区分租户，任何子域名都可以调用。管理员首次登录后必须修改这个初始密码（自动化测试可以传 `"mustChangePassword": false` 关闭，`npm run smoke` 和 `npm run dev:full` 就是这样做的）。这个请求会依次完成：在 D1 中创建租户和管理员、生成签名密钥、在 Rootstock 登记租户（issuer、JWKS、`hostUrl = https://acme.<BASE_DOMAIN>/host/v1`、令牌 120 s）、声明 host scopes、部署平台 App。返回值中的 `platform.installed` 应为 `true`；如果是 `false`，修复后执行：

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
