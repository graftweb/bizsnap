# BizSnap 设计

> 状态：设计 v1（已确认，开发中）。
> 依据：graft `main` 4bef8fc（npm 0.4.0）、rootstock `main` d9805bd（0.2.0 之后）、graft-examples、graftrun；npm 上 react-router 8.5.5 等的实时版本。结论都对照过代码，前端模板的关键结论还做了本地构建实验。§12、§13 的状态按 Graft 0.5.1、Rootstock 0.5.0 更新。

---

## 0. 结论摘要

1. **可行**。Graft（前端沙箱、路由绑定、方法/事件、主题 context）和 Rootstock（身份、两层授权、后端部署、日志/计量/审计）已经覆盖了 BizSnap 约 80% 的底座能力。剩下的部分可以在 BizSnap 一侧实现，或者用已知的绕行办法先做出第一版，不会被卡住。
2. **有三个结构性问题，必须在设计层面解决**：
   - **包注册表和存储都在浏览器里**。Graft 每个浏览器各有一份 registry 和 storage，所以要有一个**服务端包目录**，再加上**客户端同步**（CatalogSync）。业务数据一律放在 Rootstock 后端，Graft storage 只用来做缓存和草稿。
   - **运行时弹窗授权两边都没有现成机制**。BizSnap 需要自建 **PermissionBroker**：用户的授权由 BizSnap 保存，签发用户断言时并进 ceiling（上限）；弹窗只能由 Host 绘制。
   - **一个 BizSnap App 包含多个 Graft/Rootstock App**，两边都没有“包/组”的概念。安装、升级、回滚的编排都由 BizSnap 的 **Installer** 负责。
3. **技术栈建议**：
   - Shell 和 Mini App 都用 React 19 + **React Router 8（Data mode）** + Vite 8 + Tailwind 4 + shadcn/ui（radix-nova）。React Router 8.5.5 已发布；Framework mode 和 `@graftweb/vite-plugin` 的构建不兼容，实测失败，所以第一版不用。
   - 后端是 Rootstock App 模板。基础服务分成两块：一个**精简的 Host 后端**负责会话、RBAC、签令牌、包目录和安装编排；一个特权的 Rootstock **平台 App `bizsnap.platform`** 负责通知、业务审计、用户偏好。
4. 对 Graft 和 Rootstock 的改进建议见 §13。

---

## 1. 目标与范围

### 1.1 第一版要做的

- **BizSnap Host（平台 App）**：
  - 基础功能：用户与权限（RBAC）、审计与日志、通知。
  - 基础布局：顶栏、侧边栏、移动端底部导航。
  - 基础页面：仪表盘、Apps、设置/个人偏好、管理后台（用户、角色、App 管理、审计、App 诊断）。
- **BizSnap App 包**（`.bizsnap`）：内含清单 `bizsnap.json`、若干 Graft 前端（`.graft`）和 Rootstock 后端（`.rootstock`），可以带源码包 `source/`。由管理员在后台安装、升级、回滚、卸载。
- **嵌入机制**：
  - 把路径绑定到 Mini App，在主体区加载；
  - 仪表盘小部件，支持可视化编辑布局；
  - 应用快捷方式，显示在 Apps 屏，也可以固定到侧边栏。
- **权限**：安装时信任所有应用程序权限；用户委托权限由管理员选择代用户预先信任的部分，其余在 App 请求时弹窗授权，同意后记住。
- **模板与文档**：有路由前端、无路由前端、Rootstock 后端（含与基础功能的集成示例）、《BizSnap 设计手册》、集成指南。
- **主题**：亮色和暗色两套，同步到 Mini App；适配移动端和各种屏幕尺寸。

### 1.2 第一版不做（但预留接口）

- 应用内自我改进（WebPodJS 集成、AI 生成和修改 App）。第一版只预留 `source/`、草稿（draft）通道和 `describeForAI`。
- App 市场 / 跨租户的 App 目录、实时协同编辑、离线优先。

---

## 2. 总体架构

```text
┌──────────────────────── 浏览器：BizSnap Shell（Graft Host 页面，React + RR8 Data mode）────────────────────────┐
│ 顶栏 · 侧边栏 · 底部导航 · 仪表盘网格 · Apps 屏 · 设置 · 管理后台                                              │
│ ├ <Route path="/:mount/*"> → <GraftApp bind={{path}} keepAlive/>       主体区：同一时刻 1 个路径绑定               │
│ ├ 仪表盘 / Apps：N × host.mount(widget, cell, { history:"isolated", route, params })   懒挂载、休眠             │
│ ├ host.expose(BizSnap 契约)：nav / ui / notify / perm / user / audit / widget / shell                         │
│ ├ PermissionBroker（授权弹窗 + 令牌缓存失效）                                                                  │
│ ├ rootstockProxy(host, { getToken → /api/rootstock-token })                                                  │
│ └ CatalogSync：服务端包目录 ⇄ host.apps（install / setActiveVersion / uninstall）                              │
└───────┬───────────────────────────────┬────────────────────────────────────────┬────────────────────────────┘
        │ iframe + MessagePort           │ HTTPS（会话 cookie）                    │ HTTPS（Bearer，CORS）
┌───────▼──────────────────┐  ┌──────────▼───────────────────────────┐  ┌──────────▼─────────────────────────────┐
│ Graft 运行域（自托管 graftrun）│  │ BizSnap Host 后端（Node 或 Workers，Hono）│  │ Rootstock 网关 <gw>/<tenant>/<appId>/…  │
│ https://{key}.run.<域名>    │  │ · 登录 / SSO、会话                     │  │ · bizsnap.platform（特权平台 App）：      │
│ 每个 appId 一个 origin，    │  │ · 用户、角色、RBAC、用户授权（consent）   │  │   通知、业务审计、偏好、组织架构读接口     │
│ 静态文件 + SW，不存数据      │  │ · 包目录（.bizsnap 存储、版本）          │  │ · 业务 App 后端（crm、inventory…）         │
└──────────────────────────┘  │ · Installer（Rootstock admin 客户端）    │  │   SQL / KV / Blob / Queue / Cron        │
                              │ · /api/rootstock-token（签断言、换令牌）  │  └────────────────────────────────────────┘
                              │ · hostUrl：接收 env.RS.host() 调用      │
                              │ · 实时推送（SSE）→ Shell → Graft 事件     │
                              └──────────────────────────────────────┘
```

**三个站点必须分开**：Shell（`app.<域名>`）、Graft 运行域（`*.run.<域名2>`）、Rootstock 网关（`rs.<域名>`）。Graft 要求运行域和 Host 是不同的站点。运行域的 `runtime.json` 和 `frame-ancestors` 要列出 Shell 的 origin，并配置固定的 `originSalt`。

### 2.1 职责划分

| 组件 | 负责 | 不负责 |
|---|---|---|
| Shell（前端） | 布局、导航、路由绑定、仪表盘、主题、Host 级 UI（Toast、确认框、授权弹窗、命令面板）、Graft Host 方法、客户端目录同步 | 任何业务逻辑 |
| Host 后端 | 身份（会话、SSO）、RBAC、用户授权、签断言、包目录、安装编排、实时推送、只有 Host 能做的操作（`host:*` scope） | 业务数据 |
| `bizsnap.platform`（Rootstock App） | 通知收件箱、业务审计、用户偏好（侧边栏、仪表盘布局、主题）、组织架构只读视图 | 签发身份 |
| 业务 Mini App | 全部业务：前端在 Graft 中运行，后端在 Rootstock 中运行 | 全局导航，自建 Toast 或授权 UI |

**为什么把一部分基础服务做成 Rootstock App**：平台 App 和业务 App 共用一套网关、日志、计量和限流，能拿到网关算出的 `principal`（包括 `appId` 和 `chain`），审计的归属因此可信；它还可以用同一套模板开发、测试、升级，并通过 `/describe` 交给 AI。用户、角色和用户授权放在 Host 后端，因为签发断言时就要用到它们；App 通过 `env.RS.host()` 加 host scope（如 `host:users.read`）读取。

---

## 3. BizSnap App 包

### 3.1 包格式 `.bizsnap`（ZIP）

```text
acme-crm-1.2.0.bizsnap
├─ bizsnap.json              包清单（下文）
├─ apps/
│  ├─ acme.crm.web.graft     Graft 前端（主 App，可绑定路径，也包含小部件路由）
│  └─ acme.crm.mobile.graft  （可选）其他前端
├─ backends/
│  └─ acme.crm.web.rootstock Rootstock 后端（与前端同一个 appId）
├─ source/                   （可选）源代码包，为自我改进预留；安装时不加载
│  └─ acme.crm.web.src.zip   每个子 App 一份，bizsnap.json 里记录它的 digest
└─ assets/icon.svg …
```

- BizSnap 的字段**不写进 `graft.json`**：Graft 0.4 会把未知字段报成 `unknown-field` 警告（G3；0.5.0 起有 `extensions`，但 `bizsnap.json` 已经承担这个角色，不再迁移）。前后端各自的清单保持原样，可以单独用 `graft check` 和 `rootstock check` 校验。
- 子 App 的 id 用 `<vendor>.<package>.<module>`，同一个包共用前缀，便于写 allow list（如 `acme.crm.*`）。BizSnap 保留 `bizsnap.*` 命名空间。

### 3.2 清单 `bizsnap.json`（草案）

```jsonc
{
  "bizsnap": 1,
  "id": "acme.crm",                          // 包 id，是所有子 App id 的前缀
  "version": "1.2.0",
  "name": { "zh-CN": "客户管理", "en": "CRM" },
  "description": { "zh-CN": "…" },
  "icon": "assets/icon.svg",
  "requires": { "bizsnap": "^1.0", "designTokens": "^1", "packages": { "acme.masterdata": "^2" } },

  "apps": [
    { "id": "acme.crm.web", "graft": "apps/acme.crm.web.graft", "rootstock": "backends/acme.crm.web.rootstock",
      "source": { "path": "source/acme.crm.web.src.zip", "digest": "sha256-…", "build": "npm ci && npm run build" } }
  ],

  // 路径绑定：Host 在 /crm/* 的主体区加载 acme.crm.web，App 的路由对应 Host URL
  "routes": [
    { "path": "/crm", "app": "acme.crm.web", "scope": "/", "title": true, "hostParams": ["lang"] }
  ],

  // 仪表盘小部件：同一个 App 的某条路由，以 isolated 方式挂载
  "widgets": [
    { "id": "pipeline", "app": "acme.crm.web", "route": "/widgets/pipeline",
      "title": { "zh-CN": "销售漏斗" }, "size": { "default": [4, 3], "min": [3, 2], "max": [12, 6] },
      "config": { "schema": "widgets/pipeline.schema.json" },   // 可选：配置表单，经 params 下发
      "permissions": ["app:acme.crm.web:deals.read"] }           // 用户有这些权限才出现在小部件库里
  ],

  // 应用快捷方式：显示在 Apps 屏，用户可以固定到侧边栏；path 必须在本包的某个路由之下
  "shortcuts": [
    { "id": "crm-home", "title": { "zh-CN": "客户" }, "icon": "assets/icon.svg", "path": "/crm" },
    { "id": "crm-new-deal", "title": { "zh-CN": "新建商机" }, "path": "/crm/deals/new", "group": { "zh-CN": "快速操作" } }
  ],

  // 用户委托权限：给安装界面看的说明，管理员可以勾选“代全体用户预先信任”
  "delegated": {
    "app:bizsnap.platform:notify.send": { "reason": { "zh-CN": "在商机变更时通知负责人" } },
    "app:acme.masterdata.web:customers.read": { "reason": { "zh-CN": "读取客户主数据" } }
  },

  // 本包 scope 的说明（多语言），管理员编辑角色时看到；没写的用 rootstock.json 里的 description
  "scopes": {
    "app:acme.crm.web:deals.read": { "description": { "zh-CN": "查看商机", "en": "Read deals" } }
  },

  // 公开接口：其他包的 App 可以被授予的 scope
  "exports": { "scopes": ["app:acme.crm.web:deals.read"] },

  // 角色建议：安装时提供给管理员，用来把功能 scope 映射到 BizSnap 角色
  "roles": {
    "crm.user": { "name": { "zh-CN": "CRM 用户" }, "permissions": ["app:acme.crm.web:deals.read", "app:acme.crm.web:deals.write"] },
    "crm.admin": { "permissions": ["app:acme.crm.web:*"] }
  }
}
```

**安装时的校验**：
- 路径不能和 Host 保留路径冲突（`/`、`/apps`、`/settings`、`/admin`、`/api`、`/_`），也不能和已安装的包冲突（包括前缀嵌套）。
- 子 App 的 id 前缀必须是包 id。
- `delegated` 必须是各子 App 的 `rootstock.json` 中 `auth.requests.delegate` 的子集。
- 小部件和快捷方式引用的 App、路由必须存在；小部件 App 的 `graft.json` 必须是 `routing.bindable: true`（isolated 挂载要求这一项）。
- `designTokens` 和 `requires` 的版本要兼容。

用 JSON Schema 发布清单格式，提供 `bizsnap check`（CLI，内部调用 `graft check` 和 `rootstock check`）和 `bizsnap pack`。

---

## 4. Host Shell

### 4.1 布局

| 宽度 | 顶栏 | 侧边栏 | 底部导航 |
|---|---|---|---|
| ≥ 1280 | 56px：Logo / 租户、全局搜索 ⌘K、通知、帮助、用户菜单 | 256px，可折叠成 64px 的图标栏；分组：固定项（仪表盘、Apps）、用户固定的快捷方式、管理 | 无 |
| 768–1279 | 同上，搜索收成图标 | 默认 64px 图标栏，展开时浮在内容上 | 无 |
| < 768 | 52px：菜单、当前 App 标题（由 `bind.title` 镜像）、通知 | 抽屉（Sheet） | 56px + 安全区：仪表盘 / Apps / 收藏 / 我的 |

- Host 页面本身不滚动，主体区的 iframe 铺满剩余空间，滚动发生在 iframe 内；安全区只由 Host 处理。
- Mini App 只画“内容区”：不画全局导航、Logo、用户菜单。

### 4.2 路由与主体区

- Shell 用 RR8 Data mode。对每条已安装的路由动态生成 `{ path: "/crm/*", element: <MountedApp/> }`，内部是 `<GraftApp appId keepAlive bind={{ path: "/crm", adapter: useHostHistoryAdapter(...), hostParams, title: true }}/>`。
- **同一页面只有一个路径绑定**（这是 Graft 的限制）：主体区一次只显示一个 Mini App。切换后，原 App 通过 keepAlive 保留并进入休眠，回来时恢复状态；同时最多保留 2–3 个，其余交给 LRU 回收。
- 侧面板（例如“通知详情”“快速创建”）用参数绑定 `bind: { param: "panel" }`，作为右侧抽屉。
- 深链、刷新、前进后退由 Graft 的路由绑定负责；Host 服务端（SPA fallback）对所有已绑定路径都返回 Shell 页面。
- 跨 App 跳转、跳到 Host 页面：Mini App 调用 `bizsnap.nav.open({ path: "/crm/deals/42" } | { app, route }, { replace?, newTab?, panel? })`，由 Host 用 `binding.hostUrlFor` 或 RR 导航完成。iframe 没有 top navigation 权限，这是唯一的办法。

### 4.3 仪表盘

- 12 列网格，行高 80px，移动端单列。用 `react-grid-layout`（或 dnd-kit 自己实现）编辑：添加（从小部件库选，库按用户权限过滤）、拖拽、缩放（受清单中 `min`/`max` 限制）、配置（用清单中的 schema 生成表单，配置经 `params` 下发）、移除。
- 小部件的外框（标题、刷新、配置、更多菜单、拖拽柄）由 Host 绘制，Mini App 只画卡片主体，内部用 `@container` 查询适应尺寸。
- **资源控制**：
  - 每个小部件是一个 iframe，用 IntersectionObserver 懒挂载，离开视口后休眠；
  - 加载中显示与主题一致的骨架屏；
  - 建议同屏不超过 6–8 个（桌面端 `maxLiveInstances` 为 8，小屏为 3；可见的实例不会被 LRU 回收）；
  - 移动端单列，只挂载视口附近的 2–3 个。
- 布局有三层：个人布局；角色或租户的默认布局，由管理员发布；“恢复默认”。都存放在 `bizsnap.platform` 的 prefs 里。

### 4.4 Apps 屏与侧边栏

- **Apps 屏**：按包分组展示快捷方式，支持搜索；按用户权限过滤（快捷方式指向的路由所属 App 要在用户的 RBAC 内）；每项都有“固定到侧边栏”。
- **侧边栏**：固定项加用户固定的快捷方式（可排序），存放在 prefs。管理员可以为角色设置默认固定项。

### 4.5 基础页面

- **设置 / 个人**：主题（亮 / 暗 / 跟随系统）、语言、时区、通知偏好、已授权 App 的委托权限（可撤销）。
- **管理后台**：
  - 用户、角色（RBAC 编辑器，把角色映射成 scope）；
  - App 管理（安装、升级、回滚、卸载、预先信任的委托权限、配额、secrets）；
  - 审计（合并 BizSnap 审计、平台审计 `GET /v1/audit` 和业务审计）；
  - App 诊断（Rootstock 日志 `listLogs`、计量 `getMetrics`、Graft 的诊断数据）；
  - 系统设置（品牌色、Logo、默认布局）。

---

## 5. Host 提供给 App 的接口

### 5.1 前端：Graft Host 方法契约 `@bizsnap/sdk`

用 `defineContract` 定义，附带 Standard Schema（zod 或 valibot）做运行时校验。用 `host.contracts.publish` 发布，这样 `describeForAI` 能直接拿到。

| 命名空间 | 方法 / 事件 | 说明 | 所需权限 |
|---|---|---|---|
| `bizsnap.user` | `me()` → `{ id, name, email?, avatarUrl?, locale, timeZone, roles, tenant: { id, name } }` | 只含显示信息，不含凭据 | 无 |
| `bizsnap.nav` | `open(target, { replace?, newTab?, panel? })`、`hrefFor(target)`、`closePanel()`；`target` 为 `{ path }` 或 `{ app, route? }` | 跨 App 跳转、生成链接；`panel: true` 在侧边面板中打开某 App 的路由（URL 中保留，刷新后仍在）；App 内部路由照常用自己的路由器 | 无 |
| `bizsnap.ui` | `toast(opts)` → 是否点了操作按钮、`confirm(opts)` → `boolean`、`shortcut(key)` → 是否已处理 | Host 级 UI；焦点在 iframe 内时，SDK 转发全局快捷键 | 无（有频率限制） |
| `bizsnap.perm` | `check(perms)` → `Record<perm, boolean>`、`request(perms, { reason? })` → `{ granted, denied }`；事件 `changed` → `{ granted, revoked }` | 见 §6；`request` 等待用户回答，不会超时 | 无 |
| `bizsnap.notify` | 事件 `received` → `{ id, title, body?, path?, appId, createdAt }` | 前端只接收；发送由 App 后端调用 `bizsnap.platform`（需 `app:bizsnap.platform:notify.send`） | 无 |
| `bizsnap.audit` | `log(entry)` | 前端业务审计的便捷入口；Host 写入调用方的 appId 和版本 | `app:bizsnap.platform:audit.write` |
| `bizsnap.widget` | `setTitle(t \| null)`、`setBadge(b \| null)`、`openSettings()`；参数见 `WidgetParams`（`widget, placement, config, size`） | 只对小部件实例有效 | 无 |
| context | `app.context.theme` `{ mode, tokens }`、`locale`、`params` | 由 Graft 原生提供 | — |

- **默认的调用控制**：Host 方法对所有已安装的 App 开放，敏感方法在实现里检查 `ctx.caller` 和权限（`policy.canCall` 拿不到参数，见 G12）。用 `policy.canCall` 加一条规则：App 方法只允许同一个包内的 App 互相调用，或者 `bizsnap.json` 的 `requires.packages` 声明过的依赖包。
- **审计**：Shell 在 Host 方法这一层统一记录谁、哪个 App 和版本、做了什么，异步批量写入 `bizsnap.platform`。Graft 的 `host.trace` 只用于调试。

### 5.2 后端：Rootstock

| 能力 | 接口 | 说明 |
|---|---|---|
| 当前用户、角色、组织 | `ctx.principal.userId`、`principal.claims`（`roles`、`orgId`、`deptIds`、`locale`、`tz`） | Host 签进断言；行级数据权限由 App 用 claims 在 SQL 里过滤 |
| 用户目录、组织架构 | `env.RS.host().fetch("/users?q=…")` | scope `host:users.read`；Host 后端用 `createHostVerifier` 校验 |
| 通知 | `env.RS.app("bizsnap.platform").fetch("/notify", POST)` | 平台 App 存入收件箱，再回调 Host 推送：SSE → Shell → Graft 事件 |
| 业务审计 | `env.RS.app("bizsnap.platform").fetch("/audit", POST)` | principal 由网关计算，调用方不能伪造（但内容由 App 提供）；只追加 |
| 偏好 | `/prefs`（scope `prefs.self`，只给 user） | 主要由 Shell 使用 |
| 定时、离线任务 | Rootstock schedules、queues，`env.RS.asUser(u)` | 需要 grant 的 offline 加上用户的离线 consent |

我们提供一个类型化客户端 `@bizsnap/server-sdk`：`platform(env).notify(...)`、`audit(...)`、`users.search(...)`，再加上 claims 的类型和校验。补齐 Rootstock 没有类型化 Host API 的缺口（R10）。

---

## 6. 权限模型

### 6.1 三类权限

| 概念 | 含义 | 对应 | 谁决定 |
|---|---|---|---|
| **功能权限（RBAC）** | 用户能用哪些 App 的哪些功能 | 用户断言 ceiling 中的 `app:<id>:<scope>`，尽量用通配符 `app:<id>:*` 压缩 | 管理员（角色） |
| **应用程序权限** | App 以自身身份能做什么（cron、队列、出站网络、公开路径、共享 KV/Blob），以及 Graft 侧的浏览器权限、CSP 放宽、共享存储 | Rootstock 的 `AppGrant.app`；Graft 的 Grant | **安装时全部信任** |
| **用户委托权限** | App 代表用户访问**它自己以外**的资源：平台服务（`app:bizsnap.platform:*`）、Host（`host:*`）、其他业务 App 的 scope | 上限是 `AppGrant.delegate`（安装时等于全部申请）；每个用户实际信任了哪些，由 BizSnap 保存并签进 ceiling | 管理员预先信任，加上用户在弹窗里授权 |

注：Rootstock 中 App 访问**自己的**后端不需要 grant，有效权限等于声明 ∩ ceiling。所以“委托权限”只针对跨资源访问，App 自己的功能完全由 RBAC 控制。

### 6.2 ceiling 计算（方案 A，第一版）

```text
ceiling(u, azp) = RBAC(u)
                ∪ ( delegate(azp) ∩ RBAC_allowed(u) ∩ ( preTrusted(azp) ∪ consented(u, azp) ) )
```

- `preTrusted(azp)`：管理员安装时勾选、代全体用户预先信任的委托权限（租户级，可以细化到角色）。
- `consented(u, azp)`：用户在弹窗里同意的委托权限，存放在 Host 后端，带审计记录，用户和管理员都可以撤销。
- 令牌 TTL 缩短到 60–120 s（`accessTokenTtlSeconds`），降低撤销延迟；撤销时让 Shell 中该 (用户, App) 的令牌缓存失效。

### 6.3 运行时授权流程

```text
App 前端（@bizsnap/sdk）            Shell PermissionBroker                 Host 后端
  ├─ ① 主动：perm.request([p], reason) ─►  已信任（预信任或已同意）→ 立刻返回 granted
  │                                     否则：Host 绘制弹窗（App 名、图标、权限说明、理由）
  │                                     同意 ──────────────────────────────► 写 consent 和审计
  │                                     让令牌缓存失效 ◄─────────────────────
  │  ◄──────────── granted ─────────────┘
  └─ ② 被动：backend.fetch 返回 403，带 { code, missing:[全名] } → SDK 自动走 ① → 重试一次
```

- **弹窗只能由 Host 绘制**，App 不能伪造或遮挡它。同一个 App 的弹窗限频（例如被拒后 10 分钟内不再询问），并提供“拒绝且不再询问”。
- **超时**：Shell 把 `bizsnap.perm.request` 和 `bizsnap.ui.confirm` 声明为交互式方法（`interactive: true`，G4），调用没有截止时间，只能取消。`rootstock.fetch` 不是交互式方法：可能触发询问的后端调用由 App 自己用 `backend(app, { timeoutMs: 0 })` 发出。
- **被动信号**：Rootstock 的 `requireScope` 返回的 `E_FORBIDDEN` 中 `detail.missing` 是本地名（R2）。我们在 `@bizsnap/server-sdk` 里约定一种错误体，App 后端用 `needDelegation([...全名])` 返回 `403 { code: "BIZSNAP_PERMISSION_REQUIRED", permissions }`。如果目标 App 或平台 App 拒绝了跨 App 调用，调用方把错误透传给前端。Shell 用自己包装的 fetch 代理识别这种响应，也识别 Rootstock 0.3 说明了缺少哪些权限、且用户可以允许的拒绝（`detail.reason` 为 `consent` 或 `ceiling`，R2）；`@bizsnap/sdk` 的 `deniedPermissions` 和 server-sdk 的 `fromRootstock` 用同一规则。
- **离线**：App 申请了 `offline` 时，用户首次授权会同时写入 Rootstock 的 `PUT /v1/users/{u}/consents/{app}`；用户角色变化时，Host 重写或删除这份 consent（R5）。

### 6.4 平台 App 的保护

“安装时全部信任应用程序权限”**不能**自动授予特权资源。下面这些只能作为用户委托权限，或者需要管理员单独确认：
- `app:bizsnap.platform:*` 中的敏感 scope（例如以 App 自身身份读取全体用户）；
- `host:*`；
- 其他包的 scope，除非 `requires.packages` 声明了依赖，**并且**该 scope 出现在那个包的 `exports.scopes` 中（它的公开接口）。

`bizsnap.platform` 的 scope 分级，敏感 scope 只给 `principals: ["user"]`。

---

## 7. 安装、升级、卸载与客户端同步

### 7.1 Installer（Host 后端）

| 阶段 | 步骤 |
|---|---|
| 预检 | 解包 → 校验 `bizsnap.json`、各 `graft.json` 和 `rootstock.json`（调用 `checkPackage`、`rootstock check` 的库函数）→ 用 `describeInstall` 合并成一份权限清单 → 管理员确认，并勾选预先信任的委托权限 |
| 安装 | `putSecret` 在任务开始前写入。只有一个后端：`putResources`（配额，ERP 场景要调大）→ `putPackage` → `deploy({ expectedActive, grant, requireGrant })`（授权在切换前一刻写入；迁移、冒烟检查、切换）。多个后端：逐个 `putGrant` → `putResources` → `putPackage` 并用 `packages/{digest}/auth-requests` 核对授权，再用部署组（`POST /v1/deployment-groups`）同时切换，要么全部切换，要么都不切换。全部成功后，把前端写入包目录并发布；再写入路由、小部件、快捷方式、角色建议。任何一步失败就补偿：已切换的部署组整组回滚，其余子 App 新装的卸载（`DELETE /v1/apps/{id}`）、升级的回滚，授权复原 |
| 升级 | 对比新旧清单：新增的应用程序权限自动授予；新增的委托权限进入“待授权”。顺序是先后端、后前端（后端要保持向前兼容，代理会带上 `Graft-App-Version` 头，必要时后端返回 426）。可以用金丝雀发布。失败时按逆序 `rollback` |
| 回滚 | 前端：包目录切换当前版本，客户端 `setActiveVersion`。后端：`rollback`，有 schema 守卫 |
| 卸载 | 先下线前端（路由、小部件、快捷方式），再 `DELETE /v1/apps/{id}`（数据保留 30 天）；也可以选择立即清除 |

所有操作都写入 BizSnap 审计；Rootstock 平台审计会自动记录 admin 操作。

### 7.2 CatalogSync（Shell）

Graft 的 registry 每个浏览器一份，所以客户端要和服务端目录对齐：

1. 登录、目录变更推送（SSE）或定时轮询时，请求 `GET /api/catalog`，返回 `[{ appId, version, contentHash, url }]`，按用户权限过滤。
2. 和 `host.apps.list()` 对比：内容不同的就 `install({ url }, { expect: { contentHash, appId, version } })`：已有这份内容时直接激活，不下载；下载到的不是这份内容时 Graft 报 `E_PACKAGE_MISMATCH`，什么都不写（G2）。多余的就 `uninstall`。
3. 首屏只同步“路由和固定项需要的 App”，其他的在空闲时同步，并用 `host.prewarm` 预热。

---

## 8. 主题与设计系统

- **设计令牌**沿用 shadcn 的变量名（`--background`、`--primary` 等，生成的组件可以直接用），再加上 `--bs-*` 前缀的语义色、密度、布局、动效令牌。颜色用 OKLCH，中性色带一点冷调，主色是企业蓝（先用占位值）。正文字号 14px，圆角 8px，间距以 4px 为单位。
- **令牌分发**：亮、暗两套令牌打包在 `@bizsnap/ui/theme.css` 里，随每个 Mini App 一起发布。运行时通过 Graft 的 `host.setContext({ theme: { mode, tokens } })` 只同步 `mode` 和白名单内可覆盖的令牌：品牌色、`--radius`、密度、字号缩放。App 端用 `applyTheme` 校验后写到 `<html>` 上。
- **首帧主题**：Graft 0.5.0 起，iframe 的 name 带上 `theme.mode` 和 `locale`，运行域的 `/__graft/context.js` 在首次绘制前设置 `<html>` 的 `data-graft-theme`、`data-graft-locale` 和 `color-scheme`（G5），深色 Host 不再闪出浅色帧。主题 token 仍在 connect 之后由 `BizSnapProvider` 应用；在那之前 `GraftProvider` 只渲染 fallback。
- **字体**：Graft 的 CSP 只允许 `font-src 'self' data:`，所以拉丁字体 Geist 打包在 App 内，中文用系统字体，禁止外链字体。
- **浮层**：iframe 内的 Dialog、Sheet、Popover 只遮住内容区，手册明确接受这一点。Toast、全局确认、授权弹窗、命令面板走 Host 方法。
- **令牌版本契约**：`--bs-tokens-version`，包清单中声明 `designTokens: "^1"`；令牌只增加、不修改。
- **组件分发**：`@bizsnap/ui` 包含主题、Provider 和业务组件（PageHeader、DataTable、FilterBar、StatCard、EmptyState、DetailLayout 等），同时发布为 shadcn 自定义 registry，App 用 `npx shadcn add @bizsnap/data-table` 获取可修改的源码。
- **《BizSnap 设计手册》**共 12 章：原则、快速开始、基础（颜色、排版、间距、圆角、阴影、图标、动效、密度）、主题、布局、组件、模式、文案、可访问性、Mini App 集成规范、移动端、附录（令牌全表、检查清单）。

---

## 9. 模板

| 模板 | 内容 |
|---|---|
| `bizsnap-app-routed` | RR8 **Data mode**（`createBrowserRouter` 加 `lazy`），不设 basename；`graft.json` 中 `routing.bindable: true`、`routes.exclude: ["/assets/**"]`；`GraftProvider → BizSnapProvider → RouterProvider`；含 PageHeader、列表、详情、表单的示例页面 |
| `bizsnap-app-single` | 无路由（`useState` 切换视图，从 `context.params` 读配置），适合小部件、工具面板、单屏表单；**仍然保留 `bindable: true`**（isolated 挂载需要） |
| `bizsnap-backend` | Rootstock App：`rootstock.json`（scopes、delegate 申请、SQL 迁移）、`router()`、claims 校验、调用平台 App 的通知和审计示例、`needDelegation`、用 `batch(…, { expect })` 加条件更新实现库存扣减的示例（R9）、带用户输入的查询用 `withBudget`、用 `@graftweb/rootstock/testing` 写的单元测试 |
| `bizsnap-fullstack` | 上面三者组合，带 `bizsnap.json`、`bizsnap pack`，一个命令生成 `.bizsnap` |
| 开发环境 | `graft.dev.ts` 模拟 `bizsnap.*` Host 方法（`@bizsnap/sdk/dev`），可以切换亮暗主题；`rootstock dev` 在本地运行后端加一个模拟的平台 App |

依赖基线：React 19.2.7 以上、react-router 8.5.5 以上、Vite 8、@vitejs/plugin-react 6、Tailwind 4.3、shadcn 4.24、@graftweb/* 0.4、Node 22.22 以上。

**集成指南**的章节：身份与 claims、权限申请、调用平台服务、通知、审计、跨 App 跳转与调用、小部件开发、数据建模（每个领域一个库、主数据由服务提供、跨 App 写入用队列 + saga）、版本兼容。

---

## 10. 部署形态与多租户

- **私有部署（单个公司）**：
  - Shell 是静态文件，由 Host 后端或 CDN 提供；
  - Host 后端（Node，Hono）配一个数据库（Postgres 或 SQLite）；
  - Rootstock 用 `rootstock serve --workers N`（单租户）；
  - Graft 运行域用自托管的 graftrun 静态站。
  一键 docker-compose。
- **SaaS（多个公司）**：每家公司一个 Rootstock 租户（issuer 用 `https://bizsnap.example.com/t/<company>`），grant、数据、审计、限流天然隔离。代价是每个租户要分别上传和部署包（R12），由 Installer 批量执行，包按 digest 幂等。可以部署在 Cloudflare（`rootstock deploy-cloudflare`，需要 Workers Paid）。
- 配额和限流：安装时按套餐设置 `PUT resources` 和 `rate-limits`。报表和批量计算放进队列或 Cron 处理（R16、R17）。

---

## 11. 自我改进预留

- `.bizsnap` 的 `source/` 加上清单中的 `source.digest` 和 `build`，再加上 Rootstock 日志、`describe` 和 Graft `describeForAI`，构成未来 AI 修改 App 所需的输入。
- 两端都有草稿通道：Graft 用 `install(src, { draft: true })` 和 `publish`，Rootstock 用 `<id>--draft-<n>` 和 `promote`（会先对生产库试跑迁移）。草稿有自己的 origin、grant 和数据，可以安全预览。
- 将来接入 WebPodJS：在浏览器内构建，产出新的 `.bizsnap`，再走 Installer。第一版只把接口和数据格式定下来。

---

## 12. 需考虑的问题与解决方案

| # | 问题 | 影响 | 解决方案（第一版） | 长期方案 |
|---|---|---|---|---|
| 1 | Graft 的 registry 和 storage 在浏览器里 | 管理员装一次，所有用户不会自动可用；每台设备都要完整下载 | 服务端包目录 + CatalogSync；按 contentHash 安装（`expect`）；业务数据只放 Rootstock | G2：增量安装 |
| 2 | 运行时弹窗授权没有平台支持 | 核心需求 | PermissionBroker + 方案 A（consent 签进 ceiling）+ 短 TTL + 约定的错误体 | R1–R4：在线委托 consent、`E_CONSENT_REQUIRED`、代理钩子、按 App 撤销 |
| 3 | 授权弹窗等待用户时调用超时 | 授权失败 | 交互式 Host 方法（Graft 0.5.0）；可能触发询问的后端调用用 `timeoutMs: 0` | G4（已解决） |
| 4 | 多 App 包不能原子安装或升级 | 半装状态 | Installer 按依赖顺序执行 + 补偿 + 后端向前兼容 | R7：deployment group（Rootstock 0.3.0 已提供） |
| 5 | auth-requests 只针对活动部署 | 首次部署和升级时有一段报错窗口 | 解析本地清单，部署前写 grant | R6（Rootstock 0.3.0 已提供） |
| 6 | 一页只有一个路径绑定 | 主体区一次一个 App | 设计上接受；侧面板用参数绑定 | — |
| 7 | iframe 数量和内存（尤其移动端和 Safari） | 仪表盘卡顿 | 懒挂载、休眠、同屏上限、骨架屏；只装可信来源的 App | G11：一个 iframe 渲染多个小部件 |
| 8 | 小部件不能按内容自适应高度 | 布局僵硬 | 网格尺寸由清单声明，Host 控制；`bizsnap.widget.resize` | G6：`autoHeight`（Graft 0.5.0 已提供，Shell 尚未使用） |
| 9 | 主题在 connect 之前拿不到 | 首帧闪烁 | iframe 的 `color-scheme` + 骨架屏 | G5（Graft 0.5.0 已解决） |
| 10 | 浮层、Toast、快捷键跨不出 iframe | 体验割裂 | Host 方法提供 ui.* 和 shortcut 转发；手册写明规则 | G8 |
| 11 | RR Framework mode 与 vite-plugin 不兼容 | 模板选型 | 用 Data mode（已实测通过） | G7 |
| 12 | ERP 数据层：没有共享 SQL，也没有交互式事务 | 跨模块报表、库存记账 | 每个领域一个库 + 主数据服务 + 队列 saga；用条件更新加批量期望（Rootstock 0.5.0）实现原子性；跨模块报表用只读共享 SQL（`exports`/`readFrom`，Rootstock 0.6.0） | R8（0.6.0 已解决只读部分）、R9 |
| 13 | 没有实时推送 | 通知要即时到达 | Host 后端提供 SSE，Shell 再转成 Graft 事件 | R11 |
| 14 | 浏览器阻止第三方存储（Firefox 拦截全部 Cookie、Safari ITP） | 部分用户打不开 App | 启动时 `host.checkRuntime()` 给出引导；对官方可信 App 可以在新标签打开（`tabMode` 白名单） | 运行域上 PSL |
| 15 | 两个框架都在 0.x | 小版本也可能破坏兼容 | 锁定版本，升级前读 release notes，e2e 覆盖 | 推动 1.0 |
| 16 | 安全：App 是不可信代码 | 数据泄露 | Graft 沙箱和 CSP（Chromium 上强制）；Rootstock 网关 principal；平台 App 特权保护；审计；只给 App 它被授予的数据 | — |
| 17 | 断言 ceiling 随安装的 App 增多而膨胀 | Header 过大 | 尽量用通配符，按目标 App 签断言（`target`） | 待核实上限 |

---

## 13. 给 Graft / Rootstock 的改进清单

### Graft

| ID | 优先级 | 问题 → 建议 | 状态 |
|---|---|---|---|
| G1 | P0 | `createHost` 没有暴露 registry 的 `decide`，`host.apps` 也没有 `grant/setGrant`，这和 rootstock-graft 文档不符 → 暴露出来，并且修改 grant 后重新加载运行中的实例 | 0.5.0 已解决（`policy.decideGrant`、`host.apps.grant/setGrant`） |
| G2 | P0 | `install({url})` 不能校验预期的 contentHash，也不能增量安装 → 增加 `expect.contentHash`、已安装时短路、从 PackageIndex 加 blob 增量安装；文档增加“企业部署：服务端目录同步”一节 | 0.5.0 部分解决：`install(source, { expect })`、`host.apps.has`；增量安装未做 |
| G3 | P1 | 清单没有扩展字段规范 → 增加 `extensions: { "<ns>": … }` 或 `x-*`，不报警告 | 0.5.0 已解决（`extensions`） |
| G4 | P1 | 等待用户操作的 Host 方法会超时 → `ctx.extendDeadline`，或 `expose(..., { interactive: true })` | 0.5.0 已解决（`interactive: true`） |
| G5 | P1 | 主题和语言在 connect 之前拿不到，loader 页面和 iframe 都没有设置 `color-scheme` → 通过 frame seed 或早期脚本提前提供，并加 `@graftweb/app/theme` 辅助函数 | 0.5.0 已解决（`/__graft/context.js`、iframe `color-scheme`） |
| G6 | P1 | 没有内容尺寸上报 → `mount({ autoHeight })` / `<GraftApp autoHeight>` | 0.5.0 已解决（`autoHeight`） |
| G7 | P1 | vite-plugin 不兼容 Vite Environment API 和 RR Framework mode（`closeBundle` 用了顶层 outDir；打包早于 SPA 的 index.html 生成；dev 不经过 `transformIndexHtml`，history 脚本没有注入）→ 按环境取 outDir，提供 `packAfter: "app"`，用中间件改写 HTML | 0.5.0 已解决 |
| G8 | P1 | React Router 8 没有进 e2e 矩阵；文档只写了 RR7；`create` 模板版本过旧（Vite 6，没有路由模板）→ 补上 RR8（Data/Framework）e2e，增加 react-router 模板 | 0.5.0 已解决 |
| G9 | P2 | `<GraftApp>` 不能设置 iframe 的 className/style（`react/src/host.tsx`）→ 增加 `frame={{ className, style }}`，并允许更新 | 0.5.0 已解决（`frame`、`setFrameAttributes`） |
| G10 | P2 | App 请求 Host 导航没有标准 → `app.host.navigate` + `policy.onNavigateRequest`；shim 把 `target=_top` 链接转成这个请求 | 未解决 |
| G11 | P2 | Host 级 UI 没有约定（toast、confirm、快捷键转发）→ 可选的 `graft.ui.*` 契约，并写进 describeForAI | 未解决 |
| G12 | P2 | `policy.canCall` 只能同步返回，拿不到参数 → 支持异步，或提供 `host.use()` 中间件 | 0.5.0 已解决（异步 `canCall`，非布尔结果一律拒绝） |
| G13 | P2 | context 里没有 user 和 timeZone → 可选的 `context.user`（只放显示信息）和 `timeZone` | 0.5.0 已解决 |
| G14 | P2 | 仪表盘场景 iframe 太多 → 允许一个实例渲染多个区域，并写一份最佳实践 | 0.5.0 只补了文档（多 App 仪表盘） |
| G15 | P2 | 开发宿主不能切换主题或 locale；tokens 没有命名约定 → dev 面板；推荐沿用 shadcn 的变量名 | 0.5.0 已解决 |
| G16 | P2 | 没有多 App 打包工具 → 由 pack 提供“多个 .graft 打成一包”的读写和校验（可选） | 未解决 |

### Rootstock

| ID | 优先级 | 问题 → 建议 | 状态 |
|---|---|---|---|
| R1 | P0 | 在线委托 consent 不由平台强制（`server/src/auth/auth.ts`）→ `requireConsentForDelegation`，或按权限设置 consent 模式 | 0.3.0 已解决（`requireConsentForDelegation`） |
| R2 | P1 | 没有标准的“需要授权”信号，`missing` 是本地名 → 定义 `E_CONSENT_REQUIRED`，用全名，并在 `env.RS.app/host` 中透传 | 0.3.0 已解决（`detail.permissions`、`detail.reason`，`E_CONSENT_REQUIRED`） |
| R3 | P1 | `rootstockProxy` 只在 401 时重试，缓存只能整体清空 → 增加 `onDenied` / `onResponse` 钩子和 `invalidate({azp,target})` | 0.3.0 已解决（`onDenied`、`invalidate`；Shell 用自己的代理，同样处理） |
| R4 | P1 | 撤销只能针对整个用户 → `revoke` 支持按 App 撤销 | 0.4.0 已解决（`revoke { apps }`） |
| R5 | P1 | 离线 ceiling 不随角色变化 → 写进文档；可选：回调 Host 获取当前 ceiling | 0.4.0 已解决（`ceiling-changed`） |
| R6 | P1 | auth-requests 只针对活动部署 → 支持按包 digest 查询；部署时可附带 grant，或用 `requireGrant` | 0.3.0 已解决（按 digest 的 auth-requests、部署时 `grant`/`requireGrant`） |
| R7 | P1 | 没有多 App 原子部署 → deployment group | 0.3.0 已解决（deployment group） |
| R8 | P2 | 没有共享 SQL → 租户级共享 SQL，或只读副本 / 物化视图 | 未解决 |
| R9 | P2 | 只有 `batch()` → batch 支持断言语句，或受限的 `transaction(fn)` | 0.5.0 已解决（`batch(…, { expect })`） |
| R10 | P2 | Host API 没有类型和描述 → host-scopes 附带 OpenAPI，纳入 describe 和 `rootstock types` | 0.4.0 已解决（`putHostApi`） |
| R11 | P2 | 没有实时推送 → 规划 push-to-user，并与 Graft 事件桥接 | 未解决 |
| R12 | P2 | 包按租户存储 → 运营级共享包仓库 | 0.5.0 已提供（包目录 `catalog:<digest>`），Installer 尚未使用 |
| R13 | P2 | 没有源码包约定 → 增加 `provenance` 和一个不加载的 `source/` 目录 | 0.5.0 已提供（`source/`、`provenance`），BizSnap 尚未使用 |
| R14 | P2 | 没有业务审计 API → `env.RS.audit(entry)` | 0.4.0 已解决（`env.RS.audit`） |
| R15–R17 | P2 | 尽早发布 1.0；文档写明 ERP 场景的配额和限流建议值；SQL 增加时间预算 | 部分解决：配额与限流建议值（0.4.0）；SQL 预算按读取行数（0.5.0 `withBudget`），不按时间；1.0 未发布 |


---

## 14. 实施路线（按依赖顺序，不含时间估计）

1. **原型验证（技术风险）**：
   - RR8 Data mode 的 Mini App 在路径绑定和 isolated 模式下的前进后退、刷新、深链，在 Chromium、Firefox、WebKit 三个引擎上测试；
   - 8–12 个小部件时的内存和首屏时间，桌面端和 iOS 都要测；
   - CatalogSync 同步 30 个包的耗时；
   - 自托管运行域 + `originSalt` + `frame-ancestors`；
   - 方案 A 的端到端授权弹窗；
   - 断言大小上限；
   - 首次部署之前能否 `PUT secrets`。
2. **基础包**：`@bizsnap/ui`（令牌、主题、组件、shadcn registry）、`@bizsnap/sdk`（契约和 dev mock）、`@bizsnap/server-sdk`、`bizsnap.json` 的 Schema 和 `bizsnap check/pack`。
3. **Host 后端**：会话和登录、用户、角色、RBAC、用户授权、token 端点、包目录、Installer、SSE、hostUrl。
4. **`bizsnap.platform`**：通知、审计、偏好、组织架构读接口。
5. **Shell**：布局和响应式、路由绑定和主体区、Apps 屏和侧边栏定制、仪表盘和可视化编辑、PermissionBroker、CatalogSync、设置页、管理后台。
6. **模板与示例**：routed、single、backend、fullstack 四个模板，加一个示例包（例如“客户管理”和“审批”），用于端到端演示和 e2e。
7. **文档**：设计手册、集成指南、部署手册；把收集到的 Graft/Rootstock 改进项提成 issue 或 PR。
8. **部署**：docker-compose 私有部署；Cloudflare SaaS 部署。


---

## 15. 已确认的决策

1. **部署形态**：优先 SaaS 多租户（Cloudflare），同时支持企业部署到自己的 Cloudflare 账户。Host 后端用 Workers + D1。
2. **身份**：第一版只做本地账户。
3. **平台 App 的特权保护**：平台 App 的敏感 scope、`host:*` 和其他包的 scope 不在“安装时信任”之内；`bizsnap.json` 的 `exports.scopes` 声明可以被其他包使用的公开 scope。
4. **基础服务**：Host 后端 + 平台 App `bizsnap.platform`。
5. **包签名**：第一版不做。
6. 其余按推荐方案：组件底座用 Radix，小部件外框由 Shell 绘制，品牌色先用占位值。
