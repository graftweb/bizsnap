import type { Principal } from "@graftweb/rootstock";

/**
 * What the BizSnap Host signs into every user's assertion, as ctx.principal.claims. Rootstock passes claims
 * through unchecked by type, so read them through this function rather than trusting their shape.
 */
export interface BizSnapClaims {
  roles: string[];
  orgId?: string;
  deptIds: string[];
  locale?: string;
  tz?: string;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const string = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function claimsOf(principal: Principal): BizSnapClaims {
  const c = (principal.claims ?? {}) as Record<string, unknown>;
  const orgId = string(c.orgId);
  const locale = string(c.locale);
  const tz = string(c.tz);
  return { roles: strings(c.roles), deptIds: strings(c.deptIds), ...(orgId ? { orgId } : {}), ...(locale ? { locale } : {}), ...(tz ? { tz } : {}) };
}
