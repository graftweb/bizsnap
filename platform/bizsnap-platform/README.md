# bizsnap.platform

BizSnap 平台自己的 Rootstock 后端：通知收件箱、业务审计、用户偏好。Shell 和所有 App 都通过网关调用它（`<gateway>/<tenant>/bizsnap.platform/<路径>`）。调用方是谁由网关算出的 `ctx.principal` 决定，平台 App 从不相信调用方自己声称的身份。

App 后端推荐用 [`@bizsnap/server-sdk`](../../packages/server-sdk/README.md)（`platform(env).notify()`、`.audit()`），而不是直接调用下面的接口。

## Scope

| scope | principals | 用途 |
|---|---|---|
| `notify.send` | user, app | 发送通知 |
| `inbox.read` | user | 读取和清理自己的通知 |
| `audit.write` | user, app | 写业务审计 |
| `prefs.self` | user | 读写自己的偏好 |

所有用户的角色都包含这四个 scope（Host 的 BASE 权限）。App 代用户调用时，前两项和 `audit.write` 属于**用户委托权限**：用户没有允许时，返回 `403 BIZSNAP_PERMISSION_REQUIRED`，`permissions` 中是全名（如 `app:bizsnap.platform:notify.send`），Shell 据此弹窗。以 App 自身身份调用（`{ as: "app" }`）时，需要在 `rootstock.json` 的 `auth.requests.app` 中申请，安装时会自动授予 `notify.send` 和 `audit.write`。

## 通知

### `POST /notify`（`notify.send`）

```ts
// 请求
{
  to: string[];                 // 收件人 userId，1–100 个
  title: string;                // ≤ 200
  body?: string;                // ≤ 2000
  path?: string;                // 点击后打开的 Shell 路径，必须以 "/" 开头
  level?: "info" | "success" | "warning" | "error";   // 默认 info
  dedupKey?: string;            // 同一 App 对同一收件人用同一个 key 只发一次
}
// 202
{ ids: string[] }               // 新建的通知 id（去重掉的不在其中）
```

发送方 App 取 `principal.appId`；用户代发时 `principal.userId` 记为发送人。新通知通过 Host 的 `POST /host/v1/push`（`host:push`，只授予平台 App）实时推送给收件人：Shell 收到 SSE 事件 `notification`，数据为 `NotificationInfo`。

### `GET /inbox?unread=1&limit=&cursor=`（`inbox.read`）

```ts
{ items: (NotificationInfo & { level: string; read: boolean })[]; unread: number; cursor?: string }
```

新的在前，`unread` 是未读总数。

### `POST /inbox/read`（`inbox.read`）

`{ ids: string[] }` 或 `{ all: true }` → 204。

### `DELETE /inbox/{id}`（`inbox.read`）→ 204

通知保留 90 天，每天清理一次。

## 业务审计

### `POST /audit`（`audit.write`）

请求体就是 `@bizsnap/sdk` 的 `AuditEntry`：

```ts
{ action: string /* "<object>.<verb>"，小写，如 "deal.approve" */; target?: { type: string; id: string; label?: string }; data?: object /* ≤ 8 KiB */ }
// 201
{ id: string }
```

谁（`userId` 与 claims 中的 `name`）、哪个 App、经过哪些 App（`chain`）、请求 id 都由平台从 principal 填写。审计表只能追加（有触发器阻止修改和删除），删除用户时也不会清除。

### `GET /audit?action=&app=&actor=&from=&to=&cursor=&limit=`

只接受 Host 的管理凭据（principal `host`）。返回 `Page<AuditRecord>`，`source` 为 `"business"`，格式与 Host API §7.4 相同。Host 的 `GET /api/admin/audit?source=business` 就是代理这个接口。

## 偏好

| 方法与路径 | scope | 请求 / 响应 |
|---|---|---|
| `GET /prefs` | `prefs.self` | `{ items: { key, value, revision, updatedAt }[] }` |
| `PUT /prefs/{key}` | `prefs.self` | `{ value, revision? }` → `{ key, value, revision, updatedAt }`；带 `revision` 且与当前值不符时返回 409 |
| `DELETE /prefs/{key}` | `prefs.self` | 204 |
| `GET /prefs/defaults?key=` | `prefs.self` | `{ items: { key, role?, value, updatedAt }[] }`：租户默认值（没有 `role`）和用户各角色的默认值（按 claims 中的 `roles`） |
| `PUT /defaults/{key}` | Host 管理凭据 | `{ role?: string \| null, value }` → 204 |
| `DELETE /defaults/{key}?role=` | Host 管理凭据 | 204 |

key 的格式是 `^[a-z][a-z0-9.-]{0,63}$`，value 是任意 JSON（≤ 64 KiB）。Shell 使用的 key：`sidebar`、`dashboard`、`theme`、`locale`。

## 用户数据

Host 删除用户时会触发 `purge-user` 事件：平台 App 删除该用户的通知和偏好，审计记录保留。

## 开发

```sh
npm run build -w @bizsnap/platform     # dist/bizsnap.platform.rootstock
npx rootstock dev platform/bizsnap-platform
```

测试（`test/platform.test.ts`）使用 `@graftweb/rootstock/testing`，在 Node 中模拟绑定。
