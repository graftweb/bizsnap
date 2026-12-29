import { call, type WithRS } from "./http.js";

/** A user as the directory shows them: display data only. */
export interface DirectoryUser {
  id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  orgUnits?: string[];
  status: "active" | "disabled";
}

export interface OrgUnit {
  id: string;
  name: string;
  parentId?: string;
}

/**
 * The host's user directory and organization units (env.RS.host(), scopes "host:users.read" and "host:org.read").
 * Every user may read them; an app needs the delegated permission (or, with { as: "app" }, the grant).
 */
export function directory(env: WithRS, options: { as?: "app" } = {}) {
  const host = env.RS.host(options.as === "app" ? { as: "app" } : {});
  return {
    search: (q: string, o: { limit?: number; cursor?: string } = {}) => {
      const params = new URLSearchParams({ q });
      if (o.limit) params.set("limit", String(o.limit));
      if (o.cursor) params.set("cursor", o.cursor);
      return call<{ items: DirectoryUser[]; cursor?: string }>(host, "/users?" + params);
    },
    get: async (id: string): Promise<DirectoryUser | undefined> => {
      const r = await call<{ items: DirectoryUser[] }>(host, "/users?ids=" + encodeURIComponent(id));
      return r.items[0];
    },
    byIds: async (ids: string[]): Promise<DirectoryUser[]> => (ids.length ? (await call<{ items: DirectoryUser[] }>(host, "/users?ids=" + ids.map(encodeURIComponent).join(","))).items : []),
    orgUnits: async (): Promise<OrgUnit[]> => (await call<{ items: OrgUnit[] }>(host, "/org-units")).items,
  };
}
