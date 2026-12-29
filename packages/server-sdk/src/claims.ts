import type { Principal } from "@graftweb/rootstock-protocol";

/** What the BizSnap host signs into every user's assertion; an app reads it as ctx.principal.claims. */
export interface BizSnapClaims {
  /** The user's display name. */
  name: string;
  /** BizSnap role ids. */
  roles: string[];
  /** BCP 47 language tag. */
  locale: string;
  /** IANA time zone. */
  tz: string;
  /** Organization units the user belongs to, for row-level filtering. */
  orgUnits?: string[];
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/**
 * The BizSnap claims of a request, checked: undefined when there is no user, or the claims are not BizSnap's
 * (calls by an app with its own identity, by the host, anonymous ones).
 */
export function claimsOf(who: Principal | { principal: Principal }): BizSnapClaims | undefined {
  const p = "principal" in who ? who.principal : who;
  const c = p.claims;
  if (!p.userId || !c || typeof c.name !== "string" || !strings(c.roles) || typeof c.locale !== "string" || typeof c.tz !== "string") return undefined;
  return { name: c.name, roles: c.roles, locale: c.locale, tz: c.tz, ...(strings(c.orgUnits) ? { orgUnits: c.orgUnits } : {}) };
}

/** Whether the user has one of these BizSnap roles. Prefer scopes for access; roles are for finer rules. */
export function hasRole(who: Principal | { principal: Principal }, ...roles: string[]): boolean {
  const c = claimsOf(who);
  return c !== undefined && roles.some((r) => c.roles.includes(r));
}
