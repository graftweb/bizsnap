# BizSnap 集成指南

> 适用对象：Mini App 开发者（前端与 Rootstock 后端）。
> 本指南说明 App 如何使用 BizSnap 提供的身份、权限、平台服务与 Shell 能力。界面与交互规范见《[设计手册](../handbook)》，平台整体设计见《[BizSnap 设计](../design)》。
> 标注约定：**〔待定〕** = 接口尚未定稿，以对应包的类型定义为准；**〔上游〕** = 依赖 Graft / Rootstock 的改进。

## 目录

1. 包与 App
2. 身份与 claims
3. 权限
4. 平台服务：通知、审计、用户目录
5. 跨 App 导航与调用
6. 小部件
7. 数据建模
8. 版本与升级

---

## 1. 包与 App

- 一个 **BizSnap App 包**（`.bizsnap`）由 `bizsnap.json` 描述，包含一个或多个子 App：前端（`.graft`）与可选的后端（`.rootstock`）。子 App 的 id 以包 id 为前缀（包 `acme.crm` → App `acme.crm.web`）。
- 清单格式见 [`@bizsnap/manifest`](../../packages/manifest) 的 JSON Schema；`npx bizsnap check` 校验，`npx bizsnap pack` 打包。
- 起步用 [`templates/`](../../templates) 中的模板。

## 2. 身份与 claims

**前端**：`useRemote("host", User).me()` 返回当前用户的显示信息（`id`、`name`、`locale`、`timeZone`、`roles`、`tenant`），不含任何凭据。前端拿到的信息只用于显示，不用于授权判断。

**后端**：每个请求的 `ctx.principal` 由网关根据 Host 签发的断言计算，App 不能伪造：

| 字段 | 含义 |
|---|---|
| `principal.userId` | 当前用户 |
| `principal.claims.roles` | 用户的 BizSnap 角色 |
| `principal.claims.orgId`、`deptIds` | 所属租户与部门 |
| `principal.claims.locale`、`tz` | 语言与时区 |

claims 的类型与校验由 `@bizsnap/server-sdk` 提供〔待定〕。行级数据权限由 App 自己在查询中用 claims 过滤（如按 `deptIds`）。

## 3. 权限

BizSnap 有三类权限：

| 类型 | 形式 | 谁决定 |
|---|---|---|
| 功能权限 | `app:<app id>:<scope>`，在 `rootstock.json` 中声明 | 管理员把 scope 映射到角色（`bizsnap.json` 的 `roles` 为建议） |
| 用户委托权限 | App 以用户身份调用其他 App 或平台服务 | 用户在 Host 绘制的弹窗中同意，或管理员预先信任 |
| 公开接口 | `bizsnap.json` 的 `exports.scopes` | 只有导出的 scope 能被其他包的 App 申请 |

- 平台的敏感 scope（如通知、审计）不会被自动信任，必须在 `bizsnap.json` 的 `delegated` 中写明理由（安装界面展示给管理员）。
- **前端**：`Perm.check([...])` 只查询，不询问；`Perm.request([...], { reason })` 由 Host 弹窗询问用户（调用时设 `timeoutMs: 0`）；`Perm` 的 `changed` 事件在用户允许或撤销后到达。
- **后端**：发现缺少委托权限时返回 `403`，错误码 `BIZSNAP_PERMISSION_REQUIRED`，响应体列出需要的权限；前端 SDK 据此调用 `Perm.request` 并重试一次。后端用 `@bizsnap/server-sdk` 的辅助函数生成该响应〔待定〕；响应体类型见 [`@bizsnap/sdk`](../../packages/sdk/src/permissions.ts) 的 `PermissionRequiredBody`。
- 不得绘制自己的授权或登录弹窗。

## 4. 平台服务：通知、审计、用户目录

由平台 App `bizsnap.platform` 提供，后端通过 `@bizsnap/server-sdk` 调用〔待定：以该包的类型定义为准〕：

| 能力 | 用法 | 所需权限 |
|---|---|---|
| 通知 | `platform(env).notify({ to, title, body?, path? })` | `app:bizsnap.platform:notify.send`（委托） |
| 业务审计 | `platform(env).audit({ action, target?, data? })`；只追加，操作人由网关写入 | `app:bizsnap.platform:audit.write`（委托） |
| 用户目录 | `platform(env).users.search(query)` | 〔待定〕 |

- 通知应在变更发生的后端发送；前端只订阅 `Notify` 的 `received` 事件刷新相关数据，展示由 Shell 负责。
- 审计的 `action` 用 `<对象>.<动作>`（如 `deal.approve`），`data` 不超过 8 KiB，不得包含密码、令牌等敏感值。前端 `Audit.log` 仅用于纯前端操作（如导出）。

## 5. 跨 App 导航与调用

- 跳转到其他 App 或 Host 页面：`Nav.open({ app: "acme.crm.web", route: "/deals/42" })` 或 `Nav.open({ path: "/crm/deals/42" })`；显示为链接时用 `Nav.hrefFor(target)` 得到 `href`。
- App 内跳转用 React Router 的 `<Link>` / `navigate`；App 路由由 `bizsnap.json` 的 `routes` 映射到 Host 路径，App 不需要知道自己的挂载路径。
- 跨 App 的数据调用走后端：Rootstock 的 `env.RS.app("<app id>").fetch(...)`，需要对方在 `exports.scopes` 中导出该 scope，并在本包 `delegated` 或 `requires.packages` 中声明。前端 App 之间的方法调用只允许同包或已声明依赖的包。

## 6. 小部件

- 在 `bizsnap.json` 的 `widgets[]` 中声明，指向某个 App 的一条路由，以 isolated 方式挂载在仪表盘上；该 App 的 `graft.json` 必须 `routing.bindable: true`。
- 挂载参数 `app.context.params` 为 `{ widget, placement, config, size }`（类型 `WidgetParams`）；配置或尺寸变化即时到达。
- `Widget.setTitle`、`setBadge`、`openSettings`；尺寸与外观规范见设计手册 §10.5。

## 7. 数据建模

〔待定〕将覆盖：每个 App 自有数据库（Rootstock migrations）、租户隔离（多租户部署下按租户划分存储）、以 claims 过滤的行级权限、引用其他包的主数据（只存 id，读时经后端调用）、软删除与审计字段约定。

## 8. 版本与升级

- 包版本遵循 semver；`requires.bizsnap`、`requires.designTokens`、`requires.packages` 在安装时校验。
- 新版本新增的委托权限与功能 scope 在升级时展示给管理员确认。
- 数据库迁移只向前；升级失败时 Host 保留旧版本。〔待定〕回滚策略。
