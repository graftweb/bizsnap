# @bizsnap/server-sdk

给 BizSnap App 后端（Rootstock Worker）用：平台 App 的通知与业务审计、Host 的用户目录、BizSnap claims，以及在缺少委托权限时请用户授权。

```ts
import { defineWorker, router } from "@graftweb/rootstock";
import { claimsOf, directory, fromRootstock, PermissionRequiredError, platform } from "@bizsnap/server-sdk";

const api = router<Env>()
  // 业务动作引发的通知：以 App 身份发送（auth.requests.app），在标题中写明执行者
  .post("/deals/:id/won", { scope: "deals.write", user: true }, async (_req, env, ctx) => {
    const deal = await env.DB.prepare("UPDATE deals SET stage = 'won' WHERE id = ? RETURNING *").bind(ctx.params.id).first();
    const who = claimsOf(ctx)?.name ?? ctx.principal.userId!;
    const log = (e: unknown) => console.error("platform call failed", e);
    ctx.waitUntil(platform(env, { as: "app" }).notify({ to: [deal.owner], title: `${who} 赢下了商机 ${deal.title}`, path: `/crm/deals/${deal.id}`, level: "success" }).catch(log));
    ctx.waitUntil(platform(env).audit({ action: "deal.win", target: { type: "deal", id: String(deal.id) } }).catch(log));
    return Response.json({ ok: true });
  })
  // 用户主动发送的消息：代用户发送（委托），在路由中 await，缺少授权时 403 回到 Shell
  .post("/deals/:id/nudge", { scope: "deals.read", user: true }, async (_req, env, ctx) => {
    const deal = await env.DB.prepare("SELECT * FROM deals WHERE id = ?").bind(ctx.params.id).first();
    try {
      await platform(env).notify({ to: [deal.owner], title: `请跟进商机 ${deal.title}`, path: `/crm/deals/${deal.id}` });
    } catch (e) {
      if (e instanceof PermissionRequiredError) return e.toResponse(); // Shell 弹窗请用户授权，之后重试
      throw e;
    }
    return new Response(null, { status: 204 });
  });
```

- `platform(env)`：以当前用户的身份调用 `bizsnap.platform`（需要用户委托权限 `app:bizsnap.platform:notify.send` / `audit.write`；`audit.write` 对每个 App 都已信任）。代用户发送通知只用于用户主动发送的消息，且必须在路由中 `await`：在 `ctx.waitUntil` 里时响应已返回，`403` 到不了 Shell，通知会静默丢失。
- `platform(env, { as: "app" })`：以 App 自己的身份调用，需要在 `rootstock.json` 的 `auth.requests.app` 里申请（`notify.send`、`audit.write` 安装时自动授予）。用于业务动作引发的通知（标题或正文中写明执行者）、定时任务和队列。
- `directory(env)`：Host 的用户目录（`search`、`get`、`byIds`）和组织单元（`orgUnits`）。
- `claimsOf(ctx)`：经过校验的 `{ name, roles, locale, tz, orgUnits? }`；没有用户时返回 undefined。
- `needDelegation(perms)`：直接返回请求授权的 403（`BIZSNAP_PERMISSION_REQUIRED`，权限用全名）。
- `fromRootstock(appId, res, { needs? })`：把 Rootstock 说明了缺少哪些、且用户可以允许的权限的拒绝转换成全名的授权请求：`detail.permissions`（全名）且 `detail.reason` 为 `consent` 或 `ceiling`（`E_CONSENT_REQUIRED`、`E_FORBIDDEN`），以及另一个 App 自己的 `E_FORBIDDEN`（`detail.missing` 中是本地名）。Rootstock 0.3 之前的网关在用户还没有允许对方 App 的任何 scope 时只返回 `E_FORBIDDEN`，不说明缺哪些；这时用 `needs` 给出调用所需的 scope（对方 App 的本地名）。其余响应（缺少需要管理员处理的 grant、`reason: "principal"` 等）原样返回。

接口说明见 [平台 App](../../platform/bizsnap-platform/README.md) 和 [Host API](../../services/host/API.md) §8。
