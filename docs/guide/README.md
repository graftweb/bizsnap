# BizSnap 集成指南

> 适用对象：Mini App 开发者（前端与 Rootstock 后端）。
> 本指南说明 App 如何使用 BizSnap 提供的身份、权限、平台服务与 Shell 能力。界面与交互规范见《[设计手册](../handbook)》，平台整体设计见《[BizSnap 设计](../design)》。
> 标注约定：**〔待定〕** = 接口尚未定稿，以对应包的类型定义为准；**〔上游〕** = 依赖 Graft / Rootstock 的改进。

## 目录

0. 快速开始
1. 包与 App
2. 身份与 claims
3. 权限
4. 平台服务：通知、审计、用户目录
5. 跨 App 导航与调用
6. 小部件
7. 数据建模
8. 版本与升级

---

## 0. 快速开始

在任意目录用已发布的 CLI 创建 App。需要 npm 11 或更高版本（Node 24 自带；Node 22 下用 `npx -y npm@11 install`）。npm 10 安装时会报 `edgesOut` 错误；`bizsnap new` 检测到 npm 低于 11 时会给出提示，模板的 `engines` 也写明了 `npm >= 11`。

```sh
npx @bizsnap/cli new fullstack my-stock --id acme.stock # 模板：app-routed、app-single、backend、fullstack
cd my-stock
npm install
npm run dev      # 在 Graft 模拟宿主中运行，打开输出中的 “Graft dev host” 地址
npm test         # 有后端时：后端单元测试
npm run build    # 类型检查，生成 apps/*.graft 与 backends/*.rootstock
npx bizsnap pack # 校验并生成 acme.stock-0.1.0.bizsnap
```

要同时修改 `@bizsnap/*` 包和 App，就在 BizSnap 仓库的 `examples/` 下（它是仓库的 npm workspace）创建 App：先 `npm install && npm run build`，再 `npx bizsnap new fullstack examples/my-stock --id acme.stock`，然后在根目录再运行一次 `npm install` 来链接它。

在完整环境中安装：克隆 BizSnap 仓库（`git clone https://github.com/graftweb/bizsnap`），在根目录运行 `npm install && npm run build` 和 `npm run dev:full`，打开 http://localhost:5180 以 `admin` / `bizsnap-admin` 登录，在「管理 → 应用管理」上传 `.bizsnap`、安装，再打开应用。安装、权限审批等管理员操作见《[管理员指南](../admin-guide)》。

- 带后端的模板 `npm run dev` 时 `rootstock dev` 占用 8787 端口，与 `dev:full` 相同：二者不要同时运行，或用 `ROOTSTOCK_PORT=8797 npm run dev:full` 换端口（`HOST_PORT`、`SHELL_PORT` 同理）。
- 模板的目录结构、`bizsnap new` 替换了哪些 id、所有 App 都要遵守的规则，见 [`templates/`](../../templates)。

## 1. 包与 App

- 一个 **BizSnap App 包**（`.bizsnap`）由 `bizsnap.json` 描述，包含一个或多个子 App：前端（`.graft`）与可选的后端（`.rootstock`）。子 App 的 id 以包 id 为前缀（包 `acme.crm` → App `acme.crm.web`）。
- 清单格式见 [`@bizsnap/manifest`](../../packages/manifest) 的 JSON Schema；`npx bizsnap check` 校验，`npx bizsnap pack` 打包。
- 起步用 [`templates/`](../../templates) 中的模板：`npx @bizsnap/cli new backend my-stock --id acme.stock`（或 `fullstack`）创建 App 并替换示例 id。

## 2. 身份与 claims

**前端**：`useRemote("host", User).me()` 返回当前用户的显示信息（`id`、`name`、`locale`、`timeZone`、`roles`、`tenant`），不含任何凭据。只需要显示名和时区时，直接读 Graft 的 `app.context.user`（`{ id, displayName, avatar? }`）和 `app.context.timeZone`，不必调用。前端拿到的信息只用于显示，不用于授权判断。

**后端**：每个请求的 `ctx.principal` 由网关根据 Host 签发的断言计算，App 不能伪造：`userId`（当前用户）、`appId`（发起调用的 App）、`scopes`（最终生效的 scope）、`claims`（Host 写入的用户信息）。不得从请求参数中读取用户 id。

用 `@bizsnap/server-sdk` 的 `claimsOf(ctx)` 读取 claims（已校验类型；没有用户或不是 BizSnap 的 claims 时为 `undefined`）：

| 字段 | 含义 |
|---|---|
| `name` | 用户显示名 |
| `roles` | BizSnap 角色 id（`hasRole(ctx, ...)` 判断）；访问控制应优先用 scope，角色只用于更细的业务规则 |
| `locale`、`tz` | 语言（BCP 47）与时区（IANA） |
| `orgUnits` | 所属组织单元，用于行级过滤 |

行级数据权限由 App 自己在 SQL 中用 claims 过滤，例如只返回 `org_unit IS NULL OR org_unit IN (claims.orgUnits)` 的行（见 [`templates/backend`](../../templates/backend)）。

## 3. 权限

BizSnap 有三类权限：

| 类型 | 形式 | 谁决定 |
|---|---|---|
| 功能权限 | `app:<app id>:<scope>`，在 `rootstock.json` 的 `auth.scopes` 中声明 | 管理员把 scope 映射到角色（`bizsnap.json` 的 `roles` 为建议） |
| 用户委托权限 | App 以用户身份调用其他 App、平台服务或 Host（`rootstock.json` 的 `auth.requests.delegate`） | 用户在 Host 绘制的弹窗中同意，或管理员预先信任 |
| 公开接口 | `bizsnap.json` 的 `exports.scopes` | 只有导出的 scope 能被其他包的 App 申请 |

- 同一个包内的 App 互相调用不需要委托权限，由角色决定。
- `rootstock.json` 中 scope 的 `description` 只有一种语言。要让管理员在编辑角色时看到自己语言的说明，在 `bizsnap.json` 的 `scopes` 中写多语言说明，例如 `"scopes": { "app:acme.crm.web:deals.read": { "description": { "zh-CN": "查看商机", "en": "Read deals" } } }`。
- 平台的敏感 scope（通知、审计、用户目录等）不会被自动信任，必须在 `bizsnap.json` 的 `delegated` 中写明理由（安装界面展示给管理员，弹窗展示给用户）。
- **前端**：`Perm.check([...])` 只查询，不询问；`Perm.request([...], { reason })` 由 Host 弹窗询问用户（等待用户回答，不会超时）；`Perm` 的 `changed` 事件在用户允许或撤销后到达。
- **后端**：缺少用户委托权限时返回 `403`，错误码 `BIZSNAP_PERMISSION_REQUIRED`，响应体列出权限全名（如 `app:bizsnap.platform:notify.send`）。Shell 的 `rootstock.fetch` 代理看到它后弹窗询问用户，同意后重试一次。因此前端对可能触发询问的调用应不设超时（`backend(app, { timeoutMs: 0 })`）。
  - 平台 App 与 Host 在缺少权限时自己返回该响应；`@bizsnap/server-sdk` 的调用会抛出 `PermissionRequiredError`，路由返回它的 `toResponse()` 即可原样透传。
  - 已知缺少时直接返回 `needDelegation([...])`。
  - 调用其他 App 收到 Rootstock 的拒绝（`detail.permissions` 为全名、`detail.reason` 为 `consent` 或 `ceiling`，或 `detail.missing` 为对方的本地 scope 名）时，用 `fromRootstock(appId, res)` 转成全名的权限请求。
  - `E_SCOPE_NOT_GRANTED` 表示管理员的 grant 中没有这项权限，弹窗无法解决，不要转换，应记录日志并返回错误。
  - 会重试，所以只能在**修改数据之前**要求权限，否则重试会重复修改。修改之后的通知（以 App 身份，见第 4 节）和审计（`audit.write` 对每个 App 都已信任）用 `ctx.waitUntil` 发送，失败只记日志。
  - **不要在 `ctx.waitUntil` 中做需要用户委托的调用**：那时响应已经返回，`403` 到不了 Shell，用户不会被询问，调用静默失败。
  - `env.RS`（以及基于它的 `platform(env)`、`directory(env)`）只能在本次调用的 wall clock 内使用：`ctx.waitUntil` 中的调用要立即发出，不要排在耗时的工作之后。超时后的调用得到 `503 E_CONTEXT_EXPIRED`，这不是权限问题，不要转成授权请求。耗时的工作放进队列。
- 不得绘制自己的授权或登录弹窗。

## 4. 平台服务：通知、审计、用户目录

后端通过 `@bizsnap/server-sdk` 调用（接口文档见 [`platform/bizsnap-platform`](../../platform/bizsnap-platform) 与 [Host API](../../services/host/API.md)）：

| 能力 | 用法 | 所需权限 |
|---|---|---|
| 通知 | `platform(env).notify({ to, title, body?, path?, level?, dedupKey? })`：`to` 为用户 id（≤ 100），`path` 为 Shell 路径（如 `/crm/deals/42`）；同一 `dedupKey` 对同一收件人只发一次 | `app:bizsnap.platform:notify.send`：以 App 身份发送时在 `auth.requests.app` 申请（安装时自动授予）；代用户发送时为委托，见下文 |
| 业务审计 | `platform(env).audit({ action, target?, data? })`：只追加；执行者、App、调用链与时间由平台根据 principal 填写 | `app:bizsnap.platform:audit.write`（委托；安装时对每个 App 预先信任，不弹窗） |
| 用户目录 | `directory(env).search(q, { limit })`、`get(id)`、`byIds(ids)`、`orgUnits()`（经 Host） | `host:users.read`、`host:org.read`（委托） |

- 默认以当前用户身份调用；定时任务、队列等没有用户的场景用 `platform(env, { as: "app" })` / `directory(env, { as: "app" })`，以 App 自身身份调用：需在 `rootstock.json` 的 `auth.requests.app` 中申请（平台的 `notify.send`、`audit.write` 安装时自动授予）。
- 通知用哪种身份：
  - **业务动作引发的通知**（商机分配、阶段变化、库存不足等）：用 `platform(env, { as: "app" })` 发送，在 `rootstock.json` 的 `auth.requests.app` 中申请 `app:bizsnap.platform:notify.send`。发送者是 App，所以要在标题或正文中写明执行者的姓名（`claimsOf(ctx)?.name`），例如 `张三 把商机「门店升级」分配给你`。这类通知通常在修改之后用 `ctx.waitUntil` 发送，以 App 身份调用不需要用户同意，不会因为没人能被询问而丢失。
  - **用户主动发送的消息**（如“请求补货”按钮）：才用用户委托（默认的 `platform(env)`），在 `auth.requests.delegate` 中申请，并在 `bizsnap.json` 的 `delegated` 中写明理由。必须在路由中 `await` 同步调用（且在修改数据之前），这样 `403 BIZSNAP_PERMISSION_REQUIRED` 才能经响应回到 Shell，由 Shell 询问用户后重试。
- 平台或 Host 的其他错误抛出 `BizSnapError`（`code`、`status`）。
- 通知应在变更发生的后端发送；前端只订阅 `Notify` 的 `received` 事件刷新相关数据，展示由 Shell 负责。
- 审计的 `action` 用 `<对象>.<动作>`（如 `deal.move`），`data` 不超过 8 KiB，不得包含密码、令牌等敏感值。前端 `Audit.log` 仅用于纯前端操作（如导出）。
- 示例：[`templates/backend`](../../templates/backend)、[`examples/crm`](../../examples/crm)。

## 5. 跨 App 导航与调用

- 跳转到其他 App 或 Host 页面：`Nav.open({ app: "acme.crm.web", route: "/deals/42" })` 或 `Nav.open({ path: "/crm/deals/42" })`；显示为链接时用 `Nav.hrefFor(target)` 得到 `href`。
- 为任意 Graft 宿主编写的 App 也可以用 Graft 0.6 的标准接口：`app.navigateHost("/crm/deals/42")` 或 `app.navigateHost({ app: "acme.crm.web", route: "/deals/42" })`，以及 `@graftweb/app/ui` 的 `hostUi(app)`（toast、confirm、prompt）和 `forwardShortcuts`；Shell 把它们映射到与 `Nav`、`Ui` 相同的导航、对话框和快捷键，限制也相同。
- App 内跳转用 React Router 的 `<Link>` / `navigate`；App 路由由 `bizsnap.json` 的 `routes` 映射到 Host 路径，App 不需要知道自己的挂载路径。
- 跨 App 的数据调用走后端：Rootstock 的 `env.RS.app("<app id>").fetch(...)`，需要对方在 `exports.scopes` 中导出该 scope，并在本包 `delegated` 或 `requires.packages` 中声明。前端 App 之间的方法调用只允许同包或已声明依赖的包。

## 6. 小部件

- 在 `bizsnap.json` 的 `widgets[]` 中声明，指向某个 App 的一条路由，以 isolated 方式挂载在仪表盘上；该 App 的 `graft.json` 必须 `routing.bindable: true`。
- 挂载参数 `app.context.params` 为 `{ widget, placement, config, size }`（类型 `WidgetParams`）；配置或尺寸变化即时到达。
- `Widget.setTitle`、`setBadge`、`openSettings`；尺寸与外观规范见设计手册 §10.5。

## 7. 数据建模

### 7.1 SQL：往返、原子性与预算（Rootstock 0.5）

- **每次 SQL 调用是一次往返**：`all()`、`first()`、`run()`、`raw()`、`batch()`、`exec()` 各是一次从 Worker 到数据库所在 Durable Object 的往返。Durable Object 建在首次使用它的请求附近、不会迁移，离得远时一次往返就要几十毫秒，依次执行的调用会累加。所以一个请求要读几样东西时：
  - 放进一个 `db.batch([...])`：一次往返，结果按顺序返回（模板的 `GET /items/:sku` 一次读出物品和它的出入库记录）；
  - 用 `JOIN` 或 `IN (…)` 一次查出，不要每行查一次（模板的预留先用一条 `IN (…)` 查出全部物品）；
  - 能写成一条语句的就不要先读再写，例如 `UPDATE … RETURNING` 直接返回改后的行。
- **业务规则用批量期望保证**：`db.batch(statements, { expect: [{ index, changes?, rows? }] })` 在事务内、每条语句执行后检查它改动或返回的行数（一个数，或 `{ min, max }`）；不满足就整批回滚，抛出 `E_SQL`，`detail.failedExpectation.index` 指出是哪一条。“库存够才扣”写成 `UPDATE items SET on_hand = on_hand - ? WHERE sku = ? AND on_hand >= ?` 并期望 `changes: 1`；同一个 `ref` 只预留一次写成 `INSERT … ON CONFLICT DO NOTHING` 并期望 `changes: 1`。并发时也成立，不需要先读再写，也不需要靠 CHECK 约束失败、再匹配错误信息（见 [`templates/backend`](../../templates/backend)）。CHECK 仍可作为不变量保留。
- **由用户输入拼成的查询加预算**：`db.withBudget({ rowsRead })` 返回同一个数据库，其中读取行数超过预算的语句以 `E_SQL_BUDGET_EXCEEDED`（400）失败，写入全部回滚。列表的搜索、报表的筛选这类查询（`LIKE '%…%'` 要读完它排除不了的每一行）用它，一个过宽的查询就会失败，而不是占住数据库。返回行的语句边读边检查；聚合、排序、写入只在结束时检查。`exec()` 不受预算限制。`@graftweb/rootstock/testing` 中预算按返回的行数计算。
- **自己实现的 `SqlDatabase`**（例如测试替身）要补上 `withBudget`：接口在 0.5 新增了这个方法，可以简单地返回自身。
- **看时间花在哪里**：网关在 App 路径的应答中带 `Server-Timing`：`rs-app`（App 的 Worker 到响应头）、`rs-sql`（SQL 往返耗时之和，`desc` 为次数）、`rs-kv`、`rs-blob`、`rs-queue`、`rs-gateway`（网关的全部时间）。`rootstock.fetch` 把这个头原样交给 App；管理后台「应用诊断」的「最近的请求」也显示它们。`rs-sql` 的次数随数据量增长，往往就是逐行查询。

### 7.2 读取其他 App 的数据库（Rootstock 0.6）

跨模块报表这类只读需求，可以直接读另一个 App 的 SQL 数据库，而不必复制数据或逐条调用它的接口（示例：[`examples/sales-report`](../../examples/sales-report) 的 `/company` 读 CRM 导出的 `api_deal_stats`）。

- **拥有方声明可读的内容**：`"DB": { "type": "sql", "migrations": "migrations/", "exports": ["api_deal_stats"] }`。导出用 `api_*` 视图，表可以在视图后面改，视图的列保持不变。
- **读取方声明绑定并申请权限**：`"resources": { "CRM": { "type": "sql", "readFrom": { "app": "acme.crm.web", "binding": "DB" }, "reason": "…" } }`，以及 `"auth": { "requests": { "app": ["infra:sql:acme.crm.web/DB#r"] } }`。
- **跨包时由管理员批准**：同一个包内的 App 安装时自动授予；读取其他包的数据库在安装计划的「需要你确认的权限」中列出，并注明可以读取其中全部数据——`exports` 是约定，不是访问控制。只授予给可信的包。未授予时 `env.CRM` 不存在，接口应返回明确的错误。
- **只读、有预算**：只能 `prepare()`/`batch()` 读；写入和 `exec()` 以 `E_FORBIDDEN` 失败。查询运行在拥有方的数据库上，默认每条语句最多读 100 万行，建议再用 `withBudget` 收紧（示例用 1 万行）。
- **不能跨库 JOIN**：自己的表和对方的视图分别查询，在 Worker 里合并。
- **注意行级权限**：经 `readFrom` 读到的是整个数据库，不经过对方按用户过滤的逻辑。按用户可见范围展示的数据（例如“我能看到的商机”）仍应经对方后端以用户身份调用（`env.RS.app(...).fetch`）；`readFrom` 适合汇总、统计等不暴露个人可见范围的数据，并用单独的 scope（示例为 `report.company`）限制谁能看。
- **测试**：`createTestEnv({ migrations: { CRM: [...对方的迁移 SQL] } })` 构建对方的数据库，之后该绑定只读。

### 7.3 其他

〔待定〕将覆盖：每个 App 自有数据库（Rootstock migrations）、租户隔离（多租户部署下按租户划分存储）、以 claims 过滤的行级权限、引用其他包的主数据（只存 id，读时经后端调用）、软删除与审计字段约定。

## 8. 版本与升级

- 包版本遵循 semver；`requires.bizsnap`、`requires.designTokens`、`requires.packages` 在安装时校验。
- 新版本新增的委托权限与功能 scope 在升级时展示给管理员确认。
- 数据库迁移只向前；升级失败时 Host 保留旧版本。〔待定〕回滚策略。
