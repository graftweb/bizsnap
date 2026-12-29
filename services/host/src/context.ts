import type { Context } from "hono";
import type { Env } from "./env.js";
import type { TenantRow, UserRow } from "./model.js";

export interface Vars {
  requestId: string;
  tenant: TenantRow;
  user: UserRow;
  /** SHA-256 of the session token. */
  sessionHash: string;
  /** The union of the user's roles' permissions. */
  permissions: string[];
}

export type AppEnv = { Bindings: Env; Variables: Vars };
export type Ctx = Context<AppEnv>;

export const clientIp = (c: Ctx) => c.req.header("cf-connecting-ip") ?? undefined;
