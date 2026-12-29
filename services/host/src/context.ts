import type { Context } from "hono";
import type { HostCall } from "@graftweb/rootstock-host";
import type { Env } from "./env.js";
import type { TenantRow, UserRow } from "./model.js";
import type { SessionRow } from "./session.js";

export interface Preloaded {
  hash: string;
  session?: SessionRow;
  user?: UserRow;
  roles: string[];
  permissions: string[];
}

export interface Vars {
  requestId: string;
  tenant: TenantRow;
  user: UserRow;
  /** SHA-256 of the session token. */
  sessionHash: string;
  /** The union of the user's roles' permissions. */
  permissions: string[];
  /** The ids of the user's roles. */
  roles: string[];
  /** What the tenant middleware read with the tenant for the session cookie, so that the session costs no more reads. */
  auth: Preloaded;
  /** A call of the host API: the app, the user and the host scopes, from a verified Rootstock token. */
  hostCall: HostCall;
  /** Server-Timing of the Rootstock answers this request relayed, put after the host's own entry. */
  upstreamTiming: string[];
}

export type AppEnv = { Bindings: Env; Variables: Vars };
export type Ctx = Context<AppEnv>;

export const clientIp = (c: Ctx) => c.req.header("cf-connecting-ip") ?? undefined;
