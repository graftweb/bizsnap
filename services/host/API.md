# BizSnap Host 后端 API

> 状态：v1 草案（随实现更新）。Shell 和管理后台按这份文档并行开发；字段命名以这里为准，实现与文档不一致时以文档为准修复实现。
> 运行环境：Cloudflare Workers + Hono + D1（另有一个 Durable Object 负责实时推送）。同一份代码既支持 SaaS 多租户，也支持部署到企业自己的 Cloudflare 账户。

## 1. 约定

### 1.1 地址与租户

| 部署 | Shell 地址 | 租户解析 |
|---|---|---|
| SaaS | `https://<tenant>.<BASE_DOMAIN>` | 子域名的第一段 |
| 企业自有账户（单租户） | `https://<任意域名>` | 固定为 `DEFAULT_TENANT` |
| 本地开发 | `http://localhost:<port>` | 请求头 `X-BizSnap-Tenant: <tenant>`，或使用 `DEFAULT_TENANT` |

- 租户 id 规则：`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`（与 Rootstock 租户 id 相同，BizSnap 租户和 Rootstock 租户一一对应）。
- Shell 与 Host 后端同源：Shell 的静态文件由同一个 Worker（静态资源绑定）提供，所有 API 都在 `/api` 下，App 回调 Host 用的接口在 `/host/v1` 下。

### 1.2 认证

- **会话 Cookie**：`__Host-bizsnap_session`（`HttpOnly; Secure; SameSite=Lax; Path=/`）。本地 http 开发时改用 `bizsnap_session`，并去掉 `Secure`。会话 30 天滑动过期，空闲 7 天失效。
- **CSRF**：除 `GET/HEAD/OPTIONS` 外，所有 `/api` 请求都必须满足两条：带 `Origin` 头且与 Shell 同源；请求体为 `application/json`（上传接口为 `application/octet-stream`）。不满足时返回 `403 E_CSRF`。
- **`/host/v1`**：只接受 Rootstock 签发的 Host 令牌（`Authorization: Bearer`，`aud: "host"`），由 `createHostVerifier` 校验，不认会话 Cookie。
- **运营接口** `/api/operator/*`：`Authorization: Bearer <OPERATOR_KEY>`。

### 1.3 错误

所有错误都用同一种响应体：

```ts
interface ErrorBody {
  error: {
    code: string;          // 例如 "E_UNAUTHENTICATED"，按 code 判断，不要按 message
    message: string;
    detail?: Record<string, unknown>;
    requestId?: string;
  };
}
```

| code | HTTP | 含义 |
|---|---|---|
| `E_UNAUTHENTICATED` | 401 | 未登录，或会话失效 |
| `E_FORBIDDEN` | 403 | 已登录，但没有这项管理权限 |
| `E_CSRF` | 403 | 缺少或错误的 `Origin` / Content-Type |
| `E_NOT_FOUND` | 404 | 资源不存在，或租户不存在 |
| `E_CONFLICT` | 409 | 并发修改（`revision` 不符），或状态不允许（比如有安装任务正在进行） |
| `E_INVALID` | 400 | 参数或请求体不合法，`detail.issues` 给出明细 |
| `E_PACKAGE_INVALID` | 422 | `.bizsnap` 校验失败，`detail.issues` 是 `ManifestIssue[]` |
| `E_RATE_LIMITED` | 429 | 太频繁（登录失败、授权弹窗等），带 `Retry-After` |
| `E_UPSTREAM` | 502 | Rootstock 网关报错，`detail` 带上游的 `code` 和 `requestId` |
| `BIZSNAP_PERMISSION_REQUIRED` | 403 | 只由 App 后端返回，Host 后端不返回；格式见 `@bizsnap/sdk` 的 `permissionRequired()` |

### 1.4 公共类型

```ts
type Localized = string | Record<string, string>;   // 与 bizsnap.json 相同
type Permission = string;                           // "app:<appId>:<scope>" | "app:<appId>:*" | "host:<scope>" | "*"
type Timestamp = string;                            // ISO 8601，UTC
interface Page<T> { items: T[]; cursor?: string }   // 分页：?limit=（默认 50，最大 200）&cursor=
```

---

## 2. 会话与当前用户

### `POST /api/auth/login`

```ts
// 请求
{ login: string; password: string }          // login 是用户名或邮箱，不区分大小写
// 200
interface Session { user: UserInfo; tenant: TenantInfo; admin: boolean; mustChangePassword: boolean; expiresAt: Timestamp }
```

- 成功时设置会话 Cookie。失败统一返回 `401 E_UNAUTHENTICATED`，不区分“用户不存在”和“密码错误”。
- 同一 (租户, login) 连续失败 5 次后锁定 15 分钟，期间返回 `429 E_RATE_LIMITED`。
- `mustChangePassword: true` 的用户登录后，除了 `POST /api/auth/password`、`GET /api/auth/session` 和 `POST /api/auth/logout`，其他接口都返回 `403 E_PASSWORD_CHANGE_REQUIRED`。

### `POST /api/auth/logout` → 204

删除当前会话，并作废该用户在本会话期间签发的 Rootstock 令牌缓存（Shell 应同时调用 `rootstockProxy.clear()`）。

### `GET /api/auth/session` → 200 `Session` | 401

Shell 启动时调用。

### `POST /api/auth/password`

```ts
{ current: string; next: string }            // next 至少 10 个字符
```

204。会让该用户的其他会话全部失效。

### `GET /api/me` → 200 `UserInfo`

与 `@bizsnap/sdk` 的 `UserInfo` 相同，Shell 用它实现 `bizsnap.user.me()`：

```ts
interface UserInfo {
  id: string; name: string; email?: string; avatarUrl?: string;
  locale: string; timeZone: string;
  roles: string[];                            // 角色 id
  tenant: { id: string; name: string };
}
interface TenantInfo { id: string; name: string; logoUrl?: string; brandColor?: string }
```

### `PATCH /api/me`

```ts
{ name?: string; locale?: string; timeZone?: string; avatarUrl?: string | null }
```

→ 200 `UserInfo`。

---

## 3. Rootstock 令牌（`rootstockProxy` 的 `getToken`）

### `POST /api/rootstock-token`

```ts
// 请求
{ azp?: string; target: string; narrow?: string }
// azp：调用方 App id，由 Shell 从 Graft 的 ctx.caller 取得，绝不能来自 App 自己的参数；Shell 自己调用时省略。
// narrow：App 要求收窄到的 scope（空格分隔），只能收窄。
// 200（形状与 Rootstock 的 TokenResponse 一致，可以直接交给 rootstockProxy）
{ access_token: string; expires_in: number; scope: string; gateway: string }
```

- 服务端签出的断言：`sub` 是用户 id；`azp`；`via: "graft"`（省略 azp 时为 `"direct"`）；`target` 是目标 App；`scope` 是 ceiling（见 §5.1）；`claims` 见下。
- `claims`（App 后端里的 `ctx.principal.claims`，类型由 `@bizsnap/server-sdk` 导出）：

```ts
interface BizSnapClaims { name: string; roles: string[]; locale: string; tz: string; orgUnits?: string[] }
```

- 令牌有效期由 Rootstock 租户策略决定，BizSnap 默认设为 120 s。
- **Shell 自己调用后端**（例如平台 App 的 `/prefs`）：省略 `azp`，`target` 写目标 App，再用响应里的 `gateway` 拼出地址 `<gateway>/<target>/<路径>`，带 `Authorization: Bearer <access_token>` 直接请求。网关的 App 路径允许跨源请求（只认 Bearer，不带 Cookie）。
- ceiling 为空（这个用户对目标 App 没有任何功能权限）时，返回 `403 E_FORBIDDEN`，`detail.target` 是目标 App。
- Rootstock 的错误（比如目标 App 没有活动部署 `E_NO_DEPLOYMENT`）原样放进 `502 E_UPSTREAM` 的 `detail.code`。

---

## 4. 包目录（CatalogSync）

### `GET /api/catalog` → 200 `Catalog`

只返回当前用户能用的内容：路由、小部件、快捷方式会按用户的功能权限过滤（小部件和快捷方式还要满足各自声明的 `permissions`）。

```ts
interface Catalog {
  revision: number;                           // 租户级，每次安装、升级、卸载都加 1；SSE 事件 catalog.changed 会带上新值
  packages: CatalogPackage[];
}
interface CatalogPackage {
  id: string; version: string; name: Localized; description?: Localized;
  iconUrl?: string;                           // /api/catalog/packages/{id}/{version}/files/<icon 路径>
  requires?: PackageRequirements;             // bizsnap.json 原样：Shell 据此放行“同包或声明了依赖的包”之间的 App 方法调用
  apps: CatalogApp[];
  routes: RouteDecl[];                        // bizsnap.json 原样（已过滤）
  widgets: (WidgetDecl & { configSchemaUrl?: string })[];
  shortcuts: (ShortcutDecl & { iconUrl?: string })[];
}
interface CatalogApp {
  appId: string;
  version: string;                            // graft.json 的 version
  contentHash: string;                        // .graft 的 contentHash，CatalogSync 安装后要核对
  url: string;                                // .graft 的地址，交给 host.apps.install({ url })；文件名含版本和内容哈希
  hasBackend: boolean;
}
```

### `GET /api/catalog/apps/{appId}/{version}-{contentHash 前 16 位}.graft`

返回 `.graft` 文件本身，`Content-Type: application/vnd.graft.package+zip`，`Cache-Control: private, max-age=31536000, immutable`。只有当前用户能用该 App 时才可下载。地址以目录中的 `url` 为准：文件名带内容哈希，同一版本号重新上传了不同内容时地址也会变，浏览器不会用到旧的缓存。

### `GET /api/catalog/packages/{id}/{version}/files/{path}`

返回包内的静态文件，只限 `assets/` 下的文件和小部件的配置 schema。

---

## 5. 权限（PermissionBroker）

### 5.1 ceiling 的计算（实现说明，供 Shell 理解行为）

```text
reach(azp)    = {azp} ∪ { delegate(azp) 涉及的 App 和 host }
RBAC(u)       = 用户各角色权限的并集 ∪ BASE（所有用户都有的权限，见 §8）
委托(u, azp)  = delegate(azp) ∩ RBAC(u) ∩ ( preTrusted(azp) ∪ consented(u, azp) )
ceiling(u, azp, target) =
    ( target == azp ? RBAC(u) 中属于 target 的部分 : ∅ )
  ∪ 委托(u, azp) 中属于 reach(azp) 的部分
```

- **同一个包内的 App 互相调用不弹窗**：如果 target 是 azp 本身或 azp 同包的其他 App，ceiling 包含该包所有 App 中 RBAC 允许的部分（App 之间的调用由角色决定）。安装时，Installer 会把同包其他 App 的 scope（`app:<同包 App>:*`）放进 `grant.delegate`，Rootstock 仍会与目标声明的 scope 求交。这些权限不会出现在 `/api/permissions` 的 `requested` 里。
- 其他包的 scope：只有本包在 `requires.packages` 中依赖了那个包、**并且**它出现在那个包的 `exports.scopes` 中，才会进入 `grant.delegate`（否则安装计划里列为 `needsApproval`，需要管理员确认），之后再由预先信任或用户同意决定是否生效。
- **业务审计默认授予**：`app:bizsnap.platform:audit.write` 只能追加，而且执行者取自 principal，风险低。Installer 把它放进每个 App 的 `grant.delegate`，ceiling 也总是带上它（前提是令牌里还有别的权限），不弹窗，也不出现在 `requested` 中。`notify.send` 不在此列，仍需用户同意或管理员预先信任。
- Shell 自己调用时（没有 azp）：`ceiling = RBAC(u) 中属于 target 的部分`。
- 为控制令牌大小（反向代理默认单个请求头最大 8 KB），ceiling 只包含该 App 能到达的资源，同一个 App 的多个 scope 合并成 `app:<id>:*` 的条件是 RBAC 本来就允许 `*`。
- “委托权限”只针对 App 访问**它自己以外**的资源。App 自己的功能只由角色决定，不会弹窗。

### `GET /api/permissions?app={appId}` → 200 `AppPermissions`

```ts
interface AppPermissions {
  app: string;
  requested: { permission: Permission; reason?: Localized }[];  // 该 App 的 delegate 申请，带 bizsnap.json 中的理由
  granted: Permission[];        // 现在实际生效的委托权限（预先信任 ∪ 用户已同意，再 ∩ RBAC）
  preTrusted: Permission[];     // 管理员代全体用户预先信任的
  consented: { permission: Permission; at: Timestamp }[];       // 用户自己同意的
  denied: Permission[];         // 用户拒绝过、现在不应再弹窗的：选了“不再询问”，或者 10 分钟内刚拒绝过
  unavailable: Permission[];    // 申请了但用户角色不允许、或管理员没有授予，弹窗也无法给的
}
```

### `POST /api/permissions/check`

```ts
{ app: string; permissions: Permission[] }  →  200 Record<Permission, boolean>
```

用于实现 `bizsnap.perm.check`。

### `POST /api/permissions/grant`

用户在 Shell 弹窗里点击“允许”或“拒绝”之后调用。

```ts
{
  app: string;
  allow: Permission[];      // 用户同意的
  deny?: Permission[];      // 用户拒绝的
  remember?: boolean;       // deny 时：不再询问（默认 false，此时只限频 10 分钟）
}
→ 200 { granted: Permission[]; denied: Permission[] }   // 与 bizsnap.perm.request 的 PermissionResult 相同
```

- 只能同意 `requested` 中、并且不在 `unavailable` 里的权限，其他的进入 `denied`。
- 记录审计（`permission.grant`、`permission.deny`）。
- App 申请了 `offline` 时，首次同意会同时写入 Rootstock 的离线 consent。
- 推送 SSE 事件 `permissions.changed`（发往该用户的所有会话）。Shell 收到后应让 `(user, azp)` 的令牌缓存失效。

### `DELETE /api/permissions/{appId}`

```ts
{ permissions?: Permission[] }   // 省略表示撤销该 App 的全部用户授权，并清掉“不再询问”
```

204。推送 `permissions.changed`。已签发的令牌最多在 120 s 后失效。

### `GET /api/me/permissions` → 200 `{ items: AppPermissions[] }`

设置页的“已授权的 App”列表：只列出有用户授权或拒绝记录的 App。

---

## 6. 实时事件（SSE）

### `GET /api/events`

`text/event-stream`。每个会话最多一条连接，再连接会断开旧的。服务端每 25 s 发一条注释行 `: ping`；连接最长 10 分钟，到时由服务端断开，客户端带 `Last-Event-ID` 重连（事件保留 5 分钟，可以补发）。

| `event:` | `data`（JSON） | 发往 | Shell 的处理 |
|---|---|---|---|
| `catalog.changed` | `{ revision: number }` | 租户内所有会话 | 重新 `GET /api/catalog` 并同步 |
| `permissions.changed` | `{ app: string; granted: Permission[]; revoked: Permission[] }`；`app` 为 `"*"` 表示角色变了，所有 App 都受影响 | 该用户的所有会话；管理员修改预先信任时发给所有会话 | 令牌缓存失效（`"*"` 时全部失效）；向对应 App 发 `bizsnap.perm.changed` |
| `notification` | `NotificationInfo`（`@bizsnap/sdk`） | 收件人的所有会话 | 显示通知；向相关 App 发 `bizsnap.notify.received` |
| `prefs.changed` | `{ keys: string[] }` | 该用户的其他会话 | 重新读取偏好（侧边栏、仪表盘、主题） |
| `session.ended` | `{ reason: "logout" \| "password" \| "disabled" }` | 被影响的会话 | 回到登录页 |

---

## 7. 管理接口

需要管理员权限（角色包含 `host:admin` 或 `*`），否则返回 `403 E_FORBIDDEN`。所有变更都写入 BizSnap 审计。

### 7.1 用户

```ts
interface AdminUser {
  id: string; login: string; name: string; email?: string;
  roles: string[];
  status: "active" | "disabled";
  mustChangePassword: boolean;
  createdAt: Timestamp; lastLoginAt?: Timestamp;
  revision: number;
}
```

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/users?q=&role=&status=&cursor=&limit=` | — | `Page<AdminUser>` |
| `POST /api/admin/users` | `{ login, name, email?, roles?, password }`（password 是初始密码，用户首次登录必须修改） | 201 `AdminUser` |
| `GET /api/admin/users/{id}` | — | `AdminUser` |
| `PATCH /api/admin/users/{id}` | `{ name?, email?, roles?, status?, revision }` | `AdminUser` |
| `POST /api/admin/users/{id}/password` | `{ password }`（重置为临时密码） | 204 |
| `DELETE /api/admin/users/{id}` | — | 204：删除用户，撤销 Rootstock 令牌与离线授权，并通知各 App 清除该用户的数据 |

- 停用用户或修改角色时，Host 会撤销该用户在 Rootstock 上的令牌，结束其会话（停用时），并推送 `session.ended` 或 `permissions.changed`。
- 不能停用、删除或降级最后一个管理员（`409 E_CONFLICT`）。

### 7.2 角色

```ts
interface Role {
  id: string;                 // 本地 id：小写字母、数字、"."、"-"
  name: Localized;
  description?: Localized;
  permissions: Permission[];  // 功能权限，例如 "app:acme.crm.web:*"、"host:admin"
  builtin: boolean;           // 内置角色 admin、member 不能删除
  source?: { package: string; role: string };  // 由包的角色建议生成时记录来源
  revision: number;
}
```

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/roles` | — | `{ items: Role[] }` |
| `POST /api/admin/roles` | `{ id, name, description?, permissions }` | 201 `Role` |
| `PATCH /api/admin/roles/{id}` | `{ name?, description?, permissions?, revision }` | `Role` |
| `DELETE /api/admin/roles/{id}` | — | 204；还有用户在用时 `409 E_CONFLICT`（`detail.users` 是人数） |
| `GET /api/admin/permissions` | — | `{ items: { permission: Permission; app?: string; description?: Localized }[] }`，供角色编辑器列出所有可选权限（已安装 App 声明的 scope 和 Host 权限） |

### 7.3 包与安装

```ts
interface PackageSummary {
  id: string; name: Localized; iconUrl?: string;
  installed?: { version: string; installedAt: Timestamp; status: InstallStatus };
  versions: string[];               // 已上传的版本，新的在前
}
type InstallStatus = "installing" | "installed" | "upgrading" | "failed" | "uninstalling";

interface UploadResult {
  id: string; version: string;
  issues: ManifestIssue[];          // @bizsnap/manifest 的检查结果，只有 warning 时也会存下这个版本
  plan: InstallPlan;
}

interface InstallPlan {
  package: { id: string; version: string; name: Localized };
  from?: string;                    // 升级前的版本
  apps: { appId: string; frontEnd: boolean; backEnd: boolean; change: "add" | "update" | "remove" | "same" }[];
  appPermissions: PlanPermission[]; // 应用程序权限：会自动授予的
  needsApproval: PlanPermission[];  // 应用程序权限中不会自动授予、需要管理员逐项确认的（平台敏感 scope、host:*、未导出的他包 scope）
  delegated: (PlanPermission & { reason?: Localized; preTrustable: boolean })[]; // 用户委托权限；管理员可以勾选代全体用户预先信任
  secrets: { appId: string; name: string; required: boolean; reason?: string; set: boolean }[];
  resources: { appId: string; binding: string; type: string; quota?: number }[];
  roles: { id: string; name?: Localized; permissions: Permission[] }[];   // 包的角色建议
  routes: { path: string; app: string; conflict?: string }[];             // conflict：与哪个已安装包冲突
  missingDependencies: { id: string; range: string; installed?: string }[];
  frontEnd: { appId: string; uses: string[]; permissions: string[]; csp?: unknown }[];  // Graft 侧的申请，只用于展示
  issues: ManifestIssue[];          // 包的检查结果（warning）
  blocking: string[];               // 不能安装的原因（路由冲突、依赖缺失、校验错误）；为空才能安装
}
interface PlanPermission {
  appId: string;
  permission: string;               // 应用程序权限还可以是 "net:<origin>"、"public:<前缀>"、"infra:<kv|blob>:<名字>#r|rw"
  new: boolean;                     // 已安装版本没有给过这个 App
  kind: "app" | "delegate";         // 应用程序权限，或用户委托权限（他包未导出的 scope 作为委托权限时也要管理员确认）
}

interface InstallRequest {
  version: string;
  approve?: Permission[];           // 管理员确认授予的 needsApproval 项（全名，加 appId 前缀："<appId> <permission>"）
  preTrusted?: string[];            // 预先信任的委托权限，格式同上
  secrets?: Record<string, Record<string, string>>;   // appId → 名字 → 值；只写，不会再返回
  quotas?: Record<string, Record<string, number>>;    // appId → 资源绑定名 → 字节
  createRoles?: string[];           // 要按建议创建的角色 id
}

interface InstallJob {
  id: string; package: string; version: string; from?: string;
  kind: "install" | "upgrade" | "rollback" | "uninstall";
  status: "running" | "succeeded" | "failed" | "compensated";
  steps: { name: string; appId?: string; status: "pending" | "running" | "done" | "failed" | "skipped"; error?: { code: string; message: string } }[];
  startedAt: Timestamp; endedAt?: Timestamp;
}
```

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/packages` | — | `{ items: PackageSummary[] }` |
| `POST /api/admin/packages` | 请求体是 `.bizsnap` 文件（`application/octet-stream`，最大 50 MB） | 201 `UploadResult`；有 error 级问题时 `422 E_PACKAGE_INVALID` |
| `GET /api/admin/packages/{id}` | — | `PackageSummary & { manifest: BizSnapManifest }`（已安装版本的清单） |
| `GET /api/admin/packages/{id}/plan?version=` | — | `InstallPlan`（安装或升级到该版本） |
| `POST /api/admin/packages/{id}/install` | `InstallRequest` | 202 `InstallJob`；未安装时为安装，已安装时为升级 |
| `POST /api/admin/packages/{id}/rollback` | `{ version }`（必须是之前装过的版本） | 202 `InstallJob` |
| `DELETE /api/admin/packages/{id}?purge=true\|false` | — | 202 `InstallJob`；`purge` 为 true 时立即清除后端数据，否则保留 30 天 |
| `GET /api/admin/packages/{id}/delegated` | — | `{ items: { appId, permission, preTrusted: boolean }[] }` |
| `PUT /api/admin/packages/{id}/delegated` | `{ preTrusted: string[] }`（格式同 `InstallRequest.preTrusted`） | 204；推送 `permissions.changed` |
| `PUT /api/admin/apps/{appId}/secrets/{name}` | `{ value }` | 204 |
| `GET /api/admin/jobs/{id}` | — | `InstallJob` |
| `GET /api/admin/jobs?package=` | — | `Page<InstallJob>` |

- `POST …/install` 的校验：`plan.blocking` 不为空时返回 `409 E_CONFLICT`（`detail.blocking`）；缺少必需的 secret 时返回 `422 E_INVALID`（`detail.secrets` 是 `"<appId> <名字>"` 列表）；版本比已安装的旧时返回 `400`，应改用 rollback。secret 在返回 202 之前就已写入 Rootstock，不会保存在 BizSnap。
- 同一租户同一时刻只能有一个安装任务（`409 E_CONFLICT`）。任务在后台执行，Shell 轮询 `GET /api/admin/jobs/{id}`（建议间隔 1 s）。
- 执行顺序（`InstallJob.steps`）：
  - 只有一个后端：`resources`（配额）→ `deploy`（`putPackage`，再 `deploy({ grant, requireGrant })`：授权在切换前一刻写入，缺少包申请的任何一项时返回 `E_SCOPE_NOT_GRANTED`，不切换）。
  - 多个后端：每个后端依次 `resources` → `upload`（`putPackage`），全部就绪后 `switch`：在一个 Rootstock 部署组里同时迁移、冒烟检查、切换，要么全部切换，要么都不切换。组的每一项带上该后端的授权（`grant`，`ifMatch` 为读到的版本）和 `requireGrant`：Rootstock 在开始之前核对所有授权（缺项时 `409 E_SCOPE_NOT_GRANTED`，`detail.missing`；授权已被改动时 `409 E_CONFLICT`；都带 `detail.appId`），切换前写入，组失败时全部复原。代码没有变化的后端不进组，只更新授权。
  - 回滚任务：每个后端 `grant` → `resources` → `rollback`。
  - 之后移除新版本不再包含的后端（`remove`），最后 `catalog`：发布前端、写入目录，`catalog.revision` 加 1，推送 `catalog.changed`。
  - 只有管理员批准了某个后端的全部 `needsApproval` 项时才核对它的授权（`requireGrant`）。
- 失败时补偿，状态为 `compensated`：已切换的部署组整组切回（`switchBack`），再逐个后端复原代码和授权（`undo`：新装的卸载，升级的回滚）。

### 7.3a 组织单元

```ts
interface OrgUnit { id: string; name: string; parentId?: string; members: number }
```

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/org-units` | — | `{ items: OrgUnit[] }` |
| `POST /api/admin/org-units` | `{ name, parentId? }` | 201 `OrgUnit` |
| `PATCH /api/admin/org-units/{id}` | `{ name?, parentId?: string \| null }` | `OrgUnit`；形成环时返回 409 |
| `DELETE /api/admin/org-units/{id}` | — | 204；还有下级单元时返回 409 |

用户所属的单元通过 `POST/PATCH /api/admin/users` 的 `orgUnits: string[]` 设置，`AdminUser` 中也有 `orgUnits`。它们会签进 claims 的 `orgUnits`，供 App 按组织做行级过滤。

### 7.3b 偏好默认值（代理平台 App）

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/defaults` | — | `{ items: { key, role?, value, updatedAt }[] }` |
| `PUT /api/admin/defaults/{key}` | `{ role?: string \| null, value }`（省略 role 表示整个租户的默认值） | 204 |
| `DELETE /api/admin/defaults/{key}?role=` | — | 204 |

### 7.4 审计

```ts
interface AuditRecord {
  id: string; at: Timestamp;
  source: "host" | "platform" | "business";   // host：本服务；platform：Rootstock 平台审计；business：App 写入的业务审计
  action: string;                             // 例如 "user.create"、"package.install"、"permission.grant"
  actor: { type: "user" | "app" | "operator" | "system"; id?: string; name?: Localized };   // App 的 name 是包里的本地化名称
  appId?: string;
  chain?: string[];                           // 请求经过的 App
  target?: { type: string; id: string; label?: string };
  data?: Record<string, unknown>;
  ip?: string;
}
```

| 方法与路径 | 响应 |
|---|---|
| `GET /api/admin/audit?source=host\|platform\|business&action=&actor=&app=&from=&to=&cursor=&limit=` | `Page<AuditRecord>` |

`source=platform` 时代理 Rootstock 的 `GET /v1/audit`。其中 App 用 `env.RS.audit` 写入的条目（Rootstock 0.4 起），执行者为 `{ type: "app", id: appId, name }`；`name` 取已安装 App 的名称，App 卸载后省略。代用户写入时，`chain` 为请求经过的 App。`source=business` 时以 Host 管理凭据代理 `bizsnap.platform` 的 `GET /audit`（条目带 `chain`）。

### 7.5 App 诊断（代理 Rootstock）

| 方法与路径 | 响应 |
|---|---|
| `GET /api/admin/apps/{appId}/logs?limit=&after=&before=&type=&requestId=` | Rootstock `LogPage` |
| `GET /api/admin/apps/{appId}/metrics?from=&to=&step=` | Rootstock `MetricsSeries` |
| `GET /api/admin/apps/{appId}/deployments` | Rootstock `DeploymentHistory` |
| `GET /api/admin/apps/{appId}/usage` | Rootstock `AppUsage` |

**Server-Timing**：Host 的每个响应都带 `Server-Timing`，第一项是 `app;dur=<ms>`（请求在 Worker 中花的时间）。Host 以自己的凭据代理到 App 路径的请求（`/api/admin/defaults`、`source=business` 的审计）还在其后追加 Rootstock 应答的条目（Rootstock 0.5 起）：`rs-app`（App 的 Worker 到响应头）、`rs-sql`/`rs-kv`/`rs-blob`/`rs-queue`（App 这类调用的往返耗时之和，`desc` 为次数）、`rs-gateway`（网关的全部时间）；一个请求代理多次时依次追加。上面四个诊断接口走 Rootstock 的管理 API，没有这些条目。App 经 Shell 的 `rootstock.fetch` 调用后端时，应答头原样交给 App，管理后台的「应用诊断」显示本浏览器最近的这类请求的耗时拆分。

### 7.6 租户设置

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/admin/tenant` | — | `TenantInfo & { settings: TenantSettings }` |
| `PATCH /api/admin/tenant` | `{ name?, logoUrl?, brandColor?, settings? }` | 同上 |

```ts
interface TenantSettings { defaultLocale: string; defaultTimeZone: string; tokenTtlSeconds: number /* 30–600，默认 120 */ }
```

---

## 8. 给 App 的 Host 接口（`hostUrl` = `<Shell 地址>/host/v1`）

App 后端用 `env.RS.host().fetch(path)` 调用，推荐通过 `@bizsnap/server-sdk`。Host 还把这些接口写成 OpenAPI 文档登记到 Rootstock（`PUT /v1/host-api`，`src/host-api-doc.ts`）：App 作者用 `rootstock types --host-api <网关>` 得到带类型的 `env.RS.host()`，`describeForAI` 也会把它写进给 AI 的说明。Host 声明的 scope（`PUT /v1/host-scopes`）如下：

| scope | principals | 说明 | 是否在 BASE（所有用户都有） |
|---|---|---|---|
| `users.read` | user, app | 读取用户目录（显示信息） | 是 |
| `org.read` | user, app | 读取组织单元 | 是 |
| `push` | app | 向用户推送实时事件，只授予 `bizsnap.platform` | — |
| `admin` | — | 管理权限：只在 BizSnap 的 RBAC 中使用，**不向 Rootstock 声明**，所以不会出现在任何 App 的令牌里 | 否 |

| 方法与路径 | scope | 请求 / 响应 |
|---|---|---|
| `GET /host/v1/users?q=&ids=a,b&limit=` | `users.read` | `Page<DirectoryUser>` |
| `GET /host/v1/users/{id}` | `users.read` | `DirectoryUser` |
| `GET /host/v1/org-units` | `org.read` | `{ items: { id, name, parentId? }[] }` |
| `POST /host/v1/push` | `push` | `{ events: { userId: string; event: "notification" \| "prefs.changed"; data: unknown }[] }`（≤ 500）→ 202。只接受 `bizsnap.platform` 以自身身份调用 |

```ts
interface DirectoryUser { id: string; name: string; email?: string; avatarUrl?: string; orgUnits?: string[]; status: "active" | "disabled" }
```

- 没有对应 scope 时：代用户调用的返回 `403`，响应体是 `permissionRequired(["host:<scope>"])`，方便调用方把它透传给前端，由 Shell 弹窗；以 App 自身身份调用的返回 `403 E_FORBIDDEN`。
- 令牌带着租户（`tnt`），Host 据此确定租户；SaaS 模式下还要求它与请求的子域名一致。
- `GET /host/v1/users` 的分页：`?q=` 搜索时按 login 排序，带 `cursor`；`?ids=a,b`（≤ 100）按 id 取，不分页。

---

## 9. 运营接口（SaaS）

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `POST /api/operator/tenants` | `{ id, name, admin: { login, name, email?, password, mustChangePassword? }, adopt?, location? }`（`location` 是租户数据位置的提示，见下文“租户数据位置”；不带时取部署变量 `DEFAULT_TENANT_LOCATION`，都没有则不带提示；`null` 表示不带提示。`mustChangePassword` 缺省 true：与管理员给新用户设的初始密码一样，首次登录后必须改密码；自动化测试可显式设为 false。Rootstock 里已有同名租户时（例如同一网关上另一个 Host 登记的），返回 `409 E_CONFLICT`，`detail.rootstock` 是它的 `{ issuer, hostUrl? }`，不做任何改动；只有显式带 `adopt: true` 才接管它，连同其中已有的 App 和数据，审计记下原来的 issuer，创建失败时也不删除它；接管时保留它原有的位置提示（没有就仍然没有，不取缺省值），除非请求带了 `location`） | 201 `TenantInfo & { location: LocationHint \| null; platform?: { installed: boolean; version?: string; deployment?: string; error?: string } }`：在 D1 中创建租户和第一个管理员，生成签名密钥，在 Rootstock 登记租户（issuer `<ISSUER_BASE>/t/<id>`，hostUrl，策略，位置提示），声明 host scopes，最后部署平台 App（失败时租户照常可用，可以重试下一项） |
| `POST /api/operator/tenants/{id}/platform` | — | 200 `{ version, digest, deployment, build? }`：（重新）部署这个构建自带的平台 App；包没有变化时不产生新部署。同时按这个构建声明 host scopes 和 Host 接口描述（与 Rootstock 中已有的相同时不写）。升级 Host 后对每个租户调用一次 |
| `GET /api/operator/tenants/{id}/platform` | — | 200 `{ bundled: { version, digest }, active: { deployment, version, digest } \| null, upToDate: boolean }`：租户当前运行的平台 App 是否就是这个构建自带的 |
| `GET /api/operator/tenants/{id}/location` | — | 200 `{ location: LocationHint \| null }`：Rootstock 登记中的位置提示 |
| `GET /api/operator/tenants/{id}/placement` | `?app=<appId>`（可重复，最多 20 个；缺省为平台 App） | 200 Rootstock 的 `TenantPlacement`：`{ tenantId, platform, hint?, gateway?, registry?, auth?, apps?: { <appId>: { <binding>: colo } } }`，各对象此刻所在的 Cloudflare 数据中心（Rootstock 0.6 起）。只是诊断，不移动任何数据；指定的 App 没有活动部署时为 `503 E_NO_DEPLOYMENT` |
| `PUT /api/operator/tenants/{id}/location` | `{ location: LocationHint \| null }`（`null` 清除提示） | 200 `{ location, previous, note }`：改写 Rootstock 登记中的位置提示，登记的其余部分（issuer、JWKS、hostUrl、策略）原样保留；与原来相同时不写。**只影响此后新建的数据**（`note` 写明这一点）：已有的数据留在原处，不会迁移。审计记 `tenant.location`（`{ from, to }`） |
| `GET /api/operator/tenants` | — | `Page<TenantInfo & { createdAt: Timestamp }>` |
| `DELETE /api/operator/tenants/{id}` | — | 204：删除 Rootstock 租户（级联清除全部 App 数据）、D1 中的租户数据（含包、安装记录、任务、组织单元）和 R2 中 `t/{id}/` 下的文件 |
| `GET /api/operator/health` | — | 200 / 503 `{ ok, checks: { db, packages, rootstock }, rootstockVia: "binding" | "url" }`：每项为 `"ok"` 或错误信息；`rootstock` 同时检验 operator key；`rootstockVia` 表示经服务绑定 `ROOTSTOCK` 还是公网地址访问 Rootstock |

**租户数据位置**（Rootstock 0.5 起）：`LocationHint` 是 Cloudflare 的 location hint 之一：`wnam`、`enam`、`sam`、`weur`、`eeur`、`apac`、`oc`、`afr`、`me`。Rootstock 把租户的注册表和认证状态，以及各 App 的数据库、KV 与 blob 元数据、队列、状态和日志（都是 Durable Object）建在提示的地区附近。Durable Object 只在第一次创建时采用提示，之后不再移动，所以提示只影响此后新建的对象：建租户时就要给对；以后修改只作用于新部署的 App 等新对象。它只是提示，不保证数据存放地（不是 jurisdiction）；自托管的 Rootstock 忽略它。Rootstock 的 `PUT /v1/tenants/{id}` 整体替换登记（不带 `location` 即清除提示），所以 Host 每次重写登记都先读出原有登记，只改要改的部分。

另有不需要认证、不区分租户的 `GET /api/health` → 200 `{ ok: true }`（D1 不可用时 503 `{ ok: false }`），供负载均衡和部署检查使用。

---

## 10. 配置（Worker 环境变量与绑定）

| 名称 | 类型 | 说明 |
|---|---|---|
| `DB` | D1 | 主数据库 |
| `PACKAGES` | R2 | `.bizsnap`、`.graft`、包内静态文件 |
| `HUB` | Durable Object `Hub` | 每个租户一个实例，负责 SSE 推送 |
| `INSTALLER` | Durable Object `Installer` | 每个租户一个实例，在 alarm 中执行安装任务 |
| （模块） | `*.rootstock` 数据模块 | 平台 App 的包（`@bizsnap/platform` 的构建产物）打进 Worker，用于建租户时部署 |
| `ASSETS` | 静态资源 | Shell 的构建产物 |
| `TENANT_MODE` | var | `"subdomain"` \| `"single"` \| `"header"`（开发） |
| `ALLOW_HEADER_TENANT` | var | `"1"`：允许 `header` 模式用于 localhost 以外的地址（仅预发布）；否则 `header` 模式下非 localhost 的请求返回 `500 E_CONFIG` |
| `BASE_DOMAIN` | var | SaaS 的根域名 |
| `DEFAULT_TENANT` | var | `single` / `header` 模式的缺省租户 |
| `ROOTSTOCK_URL` | var | Rootstock 网关 |
| `GRAFT_RUNTIME_ORIGIN` | var | 应用的 Graft runtime 来源模板（默认 `https://{app}.graftrun.top`），Shell 页面 CSP 的 `frame-src` |
| `ISSUER_BASE` | var | 断言 issuer 的前缀 |
| `DEFAULT_TENANT_LOCATION` | var | 可选：建租户时不带 `location` 所用的位置提示（`LocationHint`）；空表示不带提示；不是合法提示时建租户返回 `500 E_CONFIG` |
| `ROOTSTOCK_OPERATOR_KEY` | secret | 登记 Rootstock 租户用 |
| `OPERATOR_KEY` | secret | BizSnap 运营接口 |
| `KEY_ENCRYPTION_KEY` | secret | 封存各租户签名私钥（AES-GCM） |
