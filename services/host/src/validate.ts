import { invalid } from "./errors.js";

export type Body = Record<string, unknown>;

export function object(v: unknown): Body {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw invalid("the body must be a JSON object");
  return v as Body;
}

export function str(b: Body, key: string, o: { min?: number; max?: number; pattern?: RegExp } = {}): string {
  const v = b[key];
  if (typeof v !== "string") throw invalid(`${key} must be a string`, [{ path: key, message: "required string" }]);
  return check(v, key, o);
}

export function optStr(b: Body, key: string, o: { min?: number; max?: number; pattern?: RegExp } = {}): string | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw invalid(`${key} must be a string`, [{ path: key, message: "string" }]);
  return check(v, key, o);
}

function check(v: string, key: string, o: { min?: number; max?: number; pattern?: RegExp }): string {
  if (o.min !== undefined && v.length < o.min) throw invalid(`${key} must be at least ${o.min} characters`, [{ path: key, message: `at least ${o.min} characters` }]);
  if (v.length > (o.max ?? 1000)) throw invalid(`${key} must be at most ${o.max ?? 1000} characters`, [{ path: key, message: "too long" }]);
  if (o.pattern && !o.pattern.test(v)) throw invalid(`${key} is not valid`, [{ path: key, message: "does not match " + o.pattern.source }]);
  return v;
}

export function strList(b: Body, key: string, o: { optional?: boolean; max?: number } = {}): string[] | undefined {
  const v = b[key];
  if (v === undefined && o.optional) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw invalid(`${key} must be a list of strings`, [{ path: key, message: "list of strings" }]);
  if (v.length > (o.max ?? 500)) throw invalid(`${key} has too many items`);
  return v as string[];
}

export function int(b: Body, key: string, o: { optional?: boolean; min?: number; max?: number } = {}): number | undefined {
  const v = b[key];
  if (v === undefined && o.optional) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v)) throw invalid(`${key} must be an integer`, [{ path: key, message: "integer" }]);
  if ((o.min !== undefined && v < o.min) || (o.max !== undefined && v > o.max)) throw invalid(`${key} is out of range`, [{ path: key, message: `${o.min ?? "-∞"}–${o.max ?? "∞"}` }]);
  return v;
}

/** A Localized value: a string, or strings by language tag. */
export function localized(b: Body, key: string, optional = false): string | Record<string, string> | undefined {
  const v = b[key];
  if (v === undefined && optional) return undefined;
  if (typeof v === "string" && v.length > 0 && v.length <= 200) return v;
  if (typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string" && x.length <= 200) && Object.keys(v).length > 0) return v as Record<string, string>;
  throw invalid(`${key} must be a string or strings by language`, [{ path: key, message: "Localized" }]);
}

export const TENANT_ID = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/**
 * Subdomains that are no tenant: kept for the service itself (the operator's address, a web site, mail, name
 * servers), and names users could take for an official page.
 */
export const RESERVED_TENANT_IDS: ReadonlySet<string> = new Set([
  "www", "ops", "api", "admin", "app", "apps", "auth", "login", "account", "accounts", "id", "sso",
  "static", "assets", "cdn", "media", "files", "img", "status", "health", "docs", "help", "support", "blog",
  "mail", "email", "smtp", "imap", "pop", "mx", "ns", "ns1", "ns2", "dns", "ftp", "vpn",
  "bizsnap", "graft", "rootstock", "host", "platform", "root", "system", "internal", "security",
]);
export const LOGIN = /^[a-z0-9][a-z0-9._@+-]{0,127}$/;
export const ROLE_ID = /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/;
export const MIN_PASSWORD = 10;
