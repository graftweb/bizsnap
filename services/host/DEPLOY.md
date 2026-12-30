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
npm run smoke -- --env prod              # 建测试租户 → 登录 → 安装 fullstack 模板 → 调用后端 → 平台 App 经 Host 推送通知 → 卸载 → 删除租户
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
| `placement` | `BIZSNAP_PLACEMENT` | `smart` 或 `off`；名为 `prod`、`production` 的部署缺省 `smart`，其他缺省 `off`。`smart` 即 Worker 的 Smart Placement：Cloudflare 观察一段时间后，若在 D1 和 Rootstock 附近运行更快，就把 Worker 放到那里 |
| `defaultTenantLocation` | `BIZSNAP_DEFAULT_TENANT_LOCATION` | 可选：新租户数据所在地区的提示（Rootstock 的 location hint：`wnam`、`enam`、`sam`、`weur`、`eeur`、`apac`、`oc`、`afr`、`me`），写入 Worker 的 `DEFAULT_TENANT_LOCATION`；建租户的请求不带 `location` 时使用。缺省不带提示。见第 6 节 |
| `vars` | `BIZSNAP_VARS`（JSON） | 额外的 Worker 变量 |

脚本根据 `wrangler.jsonc` 生成 `services/host/wrangler.deploy-<名字>.json`（不入库），填入资源名、D1 id、变量和路由，之后的 wrangler 命令都用它；Durable Object 的迁移随部署执行。

secret 只从同名环境变量读取，不会打印，经临时文件（权限 600，部署后删除）随 `wrangler deploy --secrets-file` 上传：

- Worker 上还没有的 secret 必须提供，否则在部署前报错。
- 已有的 secret 保持不变；加 `--update-secrets` 时用环境变量替换 `OPERATOR_KEY` 和 `ROOTSTOCK_OPERATOR_KEY`。
- `KEY_ENCRYPTION_KEY` 一旦写入就不会被脚本替换（见第 3 节）。

每次部署带一个构建标识（提交号加时间，Worker 变量 `BUILD_ID`），`GET /api/health` 返回它。`wrangler deploy` 刚完成时，一部分请求仍会到达旧版本，旧版本会部署它自己打包的平台 App；所以脚本先等健康检查连续 5 次都由新构建应答，再逐个租户更新平台 App，并核对每个应答（`POST /api/operator/tenants/<id>/platform` 返回 `build` 和 `digest`）来自新构建，否则重试。平台 App 的版本显示为 `<版本>+<digest 前 8 位>`，内容变了而版本号没变时也能区分。

没有 `OPERATOR_KEY` 环境变量时，脚本跳过"更新各租户的平台 App"和需要运营 key 的检查。只读检查包括：`GET /api/health`、Shell 首页、Rootstock 网关（`ROOTSTOCK_URL` 要返回 Rootstock 而不是网页）、`GET /api/operator/health`（D1、R2、Rootstock 及其 operator key），以及每个租户的平台 App 是否为这个构建自带的版本、租户的 `/api/catalog` 是否返回 401（租户解析和 API 正常）。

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

- 一个可用的 Rootstock 网关（0.4.0 及以上），并有它的 operator key。例如 `https://rootstock-bizsnap.<account>.workers.dev`。Installer 随部署（单个后端）和部署组的每一项（多个后端）提交授权（`grant`、`requireGrant`）；更早的网关会忽略随部署提交的授权，App 就在没有授权的情况下运行，所以要先升级网关、再部署 Host。租户的位置提示（第 6 节）需要 0.5.0 及以上。在 Cloudflare 上升级网关：升级 `@graftweb/rootstock-cli` 与 `@graftweb/rootstock-server` 后，用相同的 `--url`、`--name`、`--bucket` 再执行一次 `npx rootstock deploy-cloudflare`。
- 一个专用于 BizSnap 的域名 `<BASE_DOMAIN>`（例如 `bizsnap.example.com`），托管在同一个 Cloudflare 账户中。每个租户使用 `<tenant>.<BASE_DOMAIN>`。
- Graft 运行域与 Shell 必须属于不同站点（例如 `https://{app}.graftrun.top`），由 Shell 配置，与本 Worker 无关。公共运行域 graftrun.top 允许任何 Host 嵌入。自建运行域时，它的 `/__graft/runtime.json` 的 `hosts` 和 CSP `frame-ancestors` 只列出租户的通配源 `https://*.<BASE_DOMAIN>`（Graft 0.5 起支持，覆盖任意层级的子域，不含 `<BASE_DOMAIN>` 本身），不要用 `"*"`；新增租户不用改运行域。
- Node 22.22 及以上，npm 11 及以上，wrangler 4。

### Host 与 Rootstock 在同一 Cloudflare 账户时

Cloudflare 不允许一个 Worker 用 `fetch` 访问同一账户中另一个 Worker 的 `*.workers.dev` 地址（错误 1042，表现为 404）。两个方向都要处理：

- **Host → Rootstock**（换取令牌、管理接口、部署平台 App、日志与指标代理、运营接口）：配置服务绑定 `ROOTSTOCK`（自动部署时设 `BIZSNAP_ROOTSTOCK_SERVICE=<Rootstock 的 Worker 名>`，手动部署见第 7 节）。有绑定时 Host 的所有服务端请求都经 `env.ROOTSTOCK.fetch` 发出，地址仍按 `ROOTSTOCK_URL` 拼接；浏览器照旧直连网关。`GET /api/operator/health` 的 `rootstockVia` 显示实际走的是哪条路。
- **Rootstock → Host**：Rootstock 不取 Host 的 JWKS（登记租户时公钥是内联的），但 App 经 `env.RS.host()` 调用 `/host/v1`（用户目录、组织单元、平台 App 的推送）时，Rootstock 请求登记的 `hostUrl`（`<租户地址>/host/v1`）。
  - Host 用自定义域名（SaaS 的 `*.<BASE_DOMAIN>`、单租户的自有域名）时不需要额外配置。
  - Host 在同账户的 `*.workers.dev` 上（预发布、workers.dev 上的单租户）时，部署 Rootstock 时加上 `--service <Host 的源>=<Host 的 Worker 名>`，例如 `npx rootstock deploy-cloudflare … --service https://bizsnap-host-staging.<account>.workers.dev=bizsnap-host-staging`（可重复）。它生成服务绑定和变量 `ROOTSTOCK_SERVICE_ORIGINS`，Rootstock 对这个源的请求经绑定发出，URL 与头不变。这个变量按完整的源匹配、不支持通配，所以每个租户一个源的 SaaS 部署要用自定义域名。没有配置时，这些 Host 接口会失败（例如通知推送，App 收到 404），其余功能不受影响。
- **同一个 zone**（例如 Rootstock 在 `rootstock.bizsnap.top`、Host 在 `*.bizsnap.top`）：
  - Rootstock 0.4 的 Worker 默认启用兼容性标志 `global_fetch_strictly_public`，它对同 zone 主机名的请求像来自外网的请求一样经过该 zone 的 Worker 路由，所以能到达 Host（没有这个标志时会直接发往源站、跳过路由）。同样也会经过该 zone 的 Access 与 WAF 规则：这些规则要放行 Rootstock 对 `/host/v1` 的请求。
  - Host 的通配路由 `*.<BASE_DOMAIN>/*` 也匹配网关的主机名，而且路由优先于 Rootstock 的 Custom Domain：网关地址会返回 Shell 的页面。要再加一条更具体的 Worker 路由 `<网关主机名>/*` 指向 Rootstock 的 Worker（见第 10 节）。`npm run deploy` 的检查会请求网关，返回网页而不是 Rootstock 时报错。
  - 不想处理这些，就把两者放在不同的 zone。`npm run smoke` 的“Rootstock → host”一步专门检查这条链路：平台 App 经 `/host/v1/push` 推送的通知要在 20 秒内经实时事件到达。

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

`<BASE_DOMAIN>` 本身（不带子域名）不匹配这条路由，也不对应任何租户；保留的子域名（`www`、`ops`、`api` 等）同样不是租户，见第 10 节。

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

运营接口不按子域名区分租户，任何子域名都可以调用。管理员首次登录后必须修改这个初始密码（自动化测试可以传 `"mustChangePassword": false` 关闭，`npm run smoke` 和 `npm run dev:full` 就是这样做的）。这个请求会依次完成：在 D1 中创建租户和管理员、生成签名密钥、在 Rootstock 登记租户（issuer、JWKS、`hostUrl = https://acme.<BASE_DOMAIN>/host/v1`、令牌 120 s、位置提示）、声明 host scopes、部署平台 App。返回值中的 `platform.installed` 应为 `true`；如果是 `false`，修复后执行：

```sh
curl -X POST https://ops.<BASE_DOMAIN>/api/operator/tenants/acme/platform -H "authorization: Bearer $OPERATOR_KEY"
```

**数据位置**（需要 Rootstock 0.5，建议 0.6）：在 Cloudflare 上，租户的数据（注册表、认证状态、各 App 的数据库、KV、队列和日志）建在哪里，由登记时的位置提示决定；没有提示时，建在第一次使用它的请求附近（例如执行建租户命令的运营方所在地），可能离用户很远。请求体可以带 `"location": "apac"`（取值见开头配置表中的 `defaultTenantLocation`），不带时取部署配置 `defaultTenantLocation`。**提示只影响此后新建的数据，已有数据不会移动**，所以要在建租户时给对。查看与修改：

```sh
curl https://ops.<BASE_DOMAIN>/api/operator/tenants/acme/location -H "authorization: Bearer $OPERATOR_KEY"
curl -X PUT https://ops.<BASE_DOMAIN>/api/operator/tenants/acme/location -H "authorization: Bearer $OPERATOR_KEY" \
  -H "content-type: application/json" -d '{"location":"weur"}'
```

修改后只有之后新建的对象（例如新安装的 App）建在新地区，已有 App 的数据仍在原处。

**同一个租户 id 的数据位置不会变**：数据对象按租户 id 和 App id 命名，删除租户后用同一个 id 重建，拿回的还是原来那些对象，位置也还是第一次创建时的位置，与新的提示无关。要把租户放到别处，请用一个从未用过的 id 新建。

查看数据实际在哪个数据中心运行（需要 Rootstock 0.6；只是诊断，不会移动数据）：

```sh
curl "https://ops.<BASE_DOMAIN>/api/operator/tenants/acme/placement" -H "authorization: Bearer $OPERATOR_KEY"
# {"tenantId":"acme","platform":"cloudflare","hint":"apac","gateway":"HKG","registry":"HKG","auth":"HKG","apps":{"bizsnap.platform":{"DB":"HKG"}}}
```

默认只看平台 App 的数据库；`?app=acme.crm.web&app=…` 指定有后端的 App（没有活动部署的 App 会让请求返回 `503 E_NO_DEPLOYMENT`）。

检查：

1. 打开 `https://acme.<BASE_DOMAIN>/`，应显示 Shell 的登录页。
2. `curl https://acme.<BASE_DOMAIN>/api/auth/session` 应返回 `401 E_UNAUTHENTICATED`。
3. 用管理员登录后，在“App 管理”中上传一个 `.bizsnap` 包并安装。

## 7. 企业自有账户（单租户）

与 SaaS 的不同：

- `TENANT_MODE: "single"`，`DEFAULT_TENANT: "<租户 id>"`，`PUBLIC_URL: "https://erp.example.com"`，`ISSUER_BASE` 通常与 `PUBLIC_URL` 相同。
- 路由改为自定义域名：`"routes": [{ "pattern": "erp.example.com", "custom_domain": true }]`。
- 第 6 步只做一次，`id` 必须等于 `DEFAULT_TENANT`。
- Rootstock 可以是企业自己账户中的另一个 Worker（`rootstock deploy-cloudflare`）。两个 Worker 在同一账户时，可以把 `ROOTSTOCK` 配成服务绑定（`"services": [{ "binding": "ROOTSTOCK", "service": "<rootstock worker 名>" }]`），绕过 workers.dev 之间的公网请求。`ROOTSTOCK_URL` 仍需填写，它是令牌的 issuer。反方向（Rootstock → Host）：Host 用自有域名时不需要配置；Host 只在 workers.dev 上时，部署 Rootstock 时加 `--service <PUBLIC_URL>=<Host 的 Worker 名>`（第 0 节）。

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

## 9. 备份、恢复与运维

### 备份

```sh
npm run backup -- --env prod              # D1 导出为 SQL + R2 对象清单
npm run backup -- --env prod --download   # 另外下载全部 R2 对象并核对大小
```

配置与部署脚本相同；读取 R2 需要 `CLOUDFLARE_API_TOKEN`（含 R2 读权限）和 `CLOUDFLARE_ACCOUNT_ID`。结果在 `backups/<名字>/<时间>/`（不入库）：`d1.sql`、`r2-objects.json`、可选的 `r2/` 目录和 `backup.json`。备份里有密码哈希和封存的签名私钥，按机密数据保管。

**`KEY_ENCRYPTION_KEY` 不在备份里**，而没有它，备份中的签名私钥无法解封，恢复后任何租户都不能再签发令牌。请把它离线保存（例如密码管理器或纸质），并与备份分开存放。

### 恢复

- **D1，30 天以内**：用 Time Travel 恢复到某个时间点，不需要备份文件：`npx wrangler d1 time-travel restore <D1 名> --timestamp <ISO 时间>`。
- **D1，从导出文件**：新建一个数据库并导入，再让部署指向它：

  ```sh
  cd services/host
  npx wrangler d1 create <D1 名>-restored
  npx wrangler d1 execute <D1 名>-restored --remote --file ../../backups/prod/<时间>/d1.sql
  cd ../.. && BIZSNAP_D1_NAME=<D1 名>-restored npm run deploy -- --env prod
  ```

  导出包含迁移记录表，部署时不会重复执行已有的迁移。Worker 必须使用与备份时相同的 `KEY_ENCRYPTION_KEY`。
- **R2**：把下载的对象按原来的 key 放回存储桶：

  ```sh
  cd backups/prod/<时间>/r2
  find . -type f | sed 's|^\./||' | while read -r key; do npx wrangler r2 object put "<R2 存储桶>/$key" --file "$key" --remote; done
  ```

  没有下载对象时，`r2-objects.json` 列出了丢失的内容：包（`t/<租户>/packages/…`）可以由管理员重新上传，前端（`t/<租户>/apps/…`）和静态文件（`t/<租户>/files/…`）随包的重新上传一起恢复。已安装 App 的后端在 Rootstock 中，不受 R2 丢失影响，但丢失前端时客户端同步会失败。
- 恢复后运行 `npm run deploy -- --env prod --check`，确认每个租户的平台 App 和目录正常。

### 运维

- 业务数据都在 Rootstock 中，按 Rootstock 的运维文档备份。
- 日志：`npx wrangler tail <Worker 名>`。未处理的异常会带上 requestId 打印，与错误响应中的 `requestId` 对应。
- 安全机制与建议的 Cloudflare 规则见 [SECURITY.md](SECURITY.md)。
- 延迟：每个响应带 `Server-Timing: app;dur=<ms>`，即请求在 Worker 中花的时间（含 D1 和 Rootstock），与网络时间分开；代理到 Rootstock App 路径的响应在其后追加 Rootstock 的 `rs-app`、`rs-sql` 等条目与 `rs-gateway`（`rs-gateway` − `rs-app` 是 Rootstock 平台自身的时间）。App 后端的耗时拆分也显示在管理后台「应用诊断」的「最近的请求」中。`BENCH_PASSWORD=… npm run bench -- --url https://<租户>.<BASE_DOMAIN> --login <管理员>` 对 Shell 启动时的几个请求（会话、目录、令牌）各测若干次，给出中位数、p90 和 Worker 内的时间；header 模式的部署加 `--tenant <id>`。D1 只在主库所在地区执行查询，Worker 离它越远，每次往返越慢。所以带会话 cookie 的请求在一次往返中读出租户、会话、用户和角色，目录和令牌的查询也各合并成一次。D1 位置离用户较远时，正式部署缺省开启的 Smart Placement（配置项 `placement`）会把 Worker 移到离 D1 和 Rootstock 更近的地方；它需要一定流量和时间才生效，响应头 `cf-placement` 显示是否已移动（`remote-…`）。也可以考虑 D1 的读副本。

## 10. 正式环境：bizsnap.top

SaaS 部署在 `bizsnap.top` 上，每个租户是 `https://<租户>.bizsnap.top`。

1. **域名**：把 `bizsnap.top` 作为 zone 加入部署所用的 Cloudflare 账户。SSL/TLS 模式选 Full (strict)；Universal SSL 证书覆盖 `bizsnap.top` 和一级通配 `*.bizsnap.top`，所以租户只能是一级子域名（`a.b.bizsnap.top` 既没有证书，也不会解析为租户）。
2. **DNS**：添加一条代理（橙色云）的通配记录：名称 `*`，类型 AAAA，内容 `100::`。请求由 Worker 路由处理，不会到达这个地址。
3. **部署**：

   ```sh
   export BIZSNAP_BASE_DOMAIN=bizsnap.top
   export BIZSNAP_ROOTSTOCK_URL=https://rootstock.bizsnap.top   # Rootstock 网关的 Custom Domain，也是令牌的 issuer
   export BIZSNAP_ROOTSTOCK_SERVICE=rootstock-bizsnap          # 同一账户：Host 到 Rootstock 走服务绑定
   export BIZSNAP_DEFAULT_TENANT_LOCATION=apac                 # 新租户的数据建在亚太（用户主要在国内）
   export OPERATOR_KEY=… ROOTSTOCK_OPERATOR_KEY=… KEY_ENCRYPTION_KEY=…
   npm run deploy -- --env prod
   ```

   脚本生成通配路由 `*.bizsnap.top/*`（zone `bizsnap.top`），`ISSUER_BASE` 为 `https://bizsnap.top`（登记租户后不要再改）。正式环境使用自己的 D1、R2 和 secret，不要复用预发布的；`prod` 名下脚本拒绝 header 模式。
4. **保留子域名**：`www`、`ops`、`api`、`admin`、`app`、`static`、`mail`、`status`、`docs` 等（`src/validate.ts` 的 `RESERVED_TENANT_IDS`）不能建为租户，Host 也不会把它们解析为租户：访问时 API 返回 `404`。`ops.bizsnap.top` 是脚本调用运营接口和做检查时使用的地址。
5. **根域名与 www**：通配路由不匹配 `bizsnap.top` 本身。要在根域名或 `www` 上放官网，给它们单独的 DNS 记录，并让它们不经过 Host：用另一个 Worker 的 Custom Domain 或更具体的路由（例如 `www.bizsnap.top/*`，更具体的路由优先于通配路由），或者在仪表盘中为 `www.bizsnap.top/*` 添加一条不绑定 Worker 的路由，让它回到 DNS 记录指向的源站。Rootstock 网关在 `rootstock.bizsnap.top` 上，是 Rootstock Worker 的 Custom Domain，DNS 记录和证书由 Cloudflare 自动创建（`rootstock` 也在保留名里）。但 Host 的通配路由 `*.bizsnap.top/*` 优先于 Custom Domain，所以还要添加一条 Worker 路由 `rootstock.bizsnap.top/*` → `rootstock-bizsnap`（仪表盘：Workers 路由，或 API `POST /zones/{zone_id}/workers/routes`）。更具体的路由优先于通配路由，这样这个名字的请求才到 Rootstock。`npm run deploy -- --env prod` 的“the Rootstock gateway”一步会检查这一点。两者同在 zone `bizsnap.top`，Rootstock 对 `<租户>.bizsnap.top/host/v1` 的请求靠 Rootstock 0.4 默认启用的 `global_fetch_strictly_public` 经过通配路由到达 Host，zone 上的 Access 与 WAF 规则要放行它（第 0 节）。部署后用 `npm run smoke -- --env prod` 确认“Rootstock → host”一步通过。
6. **第一个租户**与检查：

   ```sh
   curl -X POST https://ops.bizsnap.top/api/operator/tenants -H "authorization: Bearer $OPERATOR_KEY" -H "content-type: application/json" \
     -d '{"id":"acme","name":"Acme","admin":{"login":"admin","name":"管理员","password":"<初始密码>"}}'
   npm run smoke -- --env prod
   ```

7. **加固**：按 SECURITY.md 第 6、10 节，用 Cloudflare WAF 把 `/api/operator/*` 限制在运营方的来源地址，并对 `POST /api/auth/login` 和包上传配置速率限制规则。
8. **备份**：定期运行 `npm run backup -- --env prod --download`，并确认 `KEY_ENCRYPTION_KEY` 已离线保存。
