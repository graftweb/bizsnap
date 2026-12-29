/*
 * The platform app (bizsnap.platform) of a tenant: deployed with the tenant, and again when the host is upgraded
 * with a newer one. It is no package in the catalog: users reach it through the Shell, apps through their grants.
 */
import { packageDigest } from "@graftweb/rootstock-protocol";
import { RootstockApiError } from "@graftweb/rootstock-host";
import { unpack, type Localized } from "@bizsnap/manifest";
import { PLATFORM_APP } from "@bizsnap/sdk";
import type { Env } from "./env.js";
import { run } from "./db.js";
import { HttpError } from "./errors.js";
import type { TenantRow } from "./model.js";
import { waitActive } from "./packages/jobs.js";
import { toGrant } from "./packages/plan.js";
import { adminClient } from "./rootstock.js";

/** The package id the platform app is recorded under. */
export const PLATFORM_PACKAGE_ID = "bizsnap";

export type PlatformPackage = () => Promise<Uint8Array>;

/** A version with the start of the package's digest: a changed package with an unchanged version tells apart. */
const label = (version: string, digest: string) => `${version}+${digest.slice(0, 8)}`;

async function readPlatform(zip: Uint8Array) {
  const files = unpack(zip);
  const raw = files.get("rootstock.json");
  if (!raw) throw new HttpError(500, "E_INTERNAL", "the platform package has no rootstock.json");
  const manifest = JSON.parse(new TextDecoder().decode(raw)) as { id: string; version: string; auth?: { scopes?: Record<string, unknown>; requests?: { app?: string[] } } };
  if (manifest.id !== PLATFORM_APP) throw new HttpError(500, "E_INTERNAL", "the platform package is not " + PLATFORM_APP);
  return { files, manifest, digest: await packageDigest(files) };
}

async function deploymentsOf(env: Env, t: TenantRow) {
  return (await adminClient(env, t)).listDeployments(PLATFORM_APP, { limit: 5 }).catch((e) => {
    if (e instanceof RootstockApiError && e.code === "E_NOT_FOUND") return { items: [], active: null };
    throw e;
  });
}

export interface PlatformStatus {
  bundled: { version: string; digest: string };
  active: { deployment: string; version: string; digest: string } | null;
  /** The active deployment runs the bundled package. */
  upToDate: boolean;
}

/** Whether the tenant runs the platform app this build bundles. */
export async function platformStatus(env: Env, t: TenantRow, zip: Uint8Array): Promise<PlatformStatus> {
  const { manifest, digest } = await readPlatform(zip);
  const history = await deploymentsOf(env, t);
  const d = history.items.find((x) => x.id === history.active);
  return {
    bundled: { version: label(manifest.version, digest), digest },
    active: d ? { deployment: d.id, version: label(d.version, d.digest), digest: d.digest } : null,
    upToDate: d?.digest === digest,
  };
}

/** What the platform app's scopes are for, in people's languages (its rootstock.json has English only). */
const PLATFORM_SCOPES: Record<string, Localized> = {
  "notify.send": { "zh-CN": "向用户发送通知", en: "Send notifications to users" },
  "inbox.read": { "zh-CN": "查看和清除自己的通知", en: "Read and clear your notifications" },
  "audit.write": { "zh-CN": "记录业务审计", en: "Record business audit entries" },
  "prefs.self": { "zh-CN": "查看和修改自己的偏好设置", en: "Read and change your own preferences" },
};

export async function installPlatform(env: Env, t: TenantRow, zip: Uint8Array): Promise<{ version: string; digest: string; deployment: string }> {
  const { files, manifest, digest } = await readPlatform(zip);
  const admin = await adminClient(env, t);
  const current = await admin.getGrant(PLATFORM_APP).catch(() => undefined);
  await admin.putGrant(PLATFORM_APP, { app: toGrant(manifest.auth?.requests?.app ?? []), delegate: [], offline: false, note: "platform" }, current ? { ifMatch: current.revision } : {});
  const history = await deploymentsOf(env, t);
  let deployment = history.items.find((d) => d.id === history.active && d.digest === digest);
  if (!deployment) {
    await admin.putPackage(PLATFORM_APP, digest, zip as Uint8Array<ArrayBuffer>);
    deployment = await waitActive(admin, PLATFORM_APP, await admin.deploy(PLATFORM_APP, { digest, expectedActive: history.active }));
  }
  await run(
    env.DB,
    "INSERT INTO apps (tenant_id, app_id, package_id, name, scopes, delegate, reasons, offline, has_front_end, has_back_end) VALUES (?, ?, ?, ?, ?, '[]', '{}', 0, 0, 1) ON CONFLICT (tenant_id, app_id) DO UPDATE SET scopes = excluded.scopes, name = excluded.name",
    t.id,
    PLATFORM_APP,
    PLATFORM_PACKAGE_ID,
    JSON.stringify({ "zh-CN": "BizSnap 平台", en: "BizSnap platform" }),
    JSON.stringify(Object.fromEntries(Object.entries(manifest.auth?.scopes ?? {}).map(([name, d]) => [name, PLATFORM_SCOPES[name] ? { ...(d as object), description: PLATFORM_SCOPES[name] } : d]))),
  );
  return { version: label(manifest.version, digest), digest, deployment: deployment.id };
}
