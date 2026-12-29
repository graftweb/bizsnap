/*
 * The host API as apps call it with env.RS.host() (routes/host-api.ts), described for Rootstock (PUT /v1/host-api):
 * `rootstock types --host-api` makes a typed env.RS.host() of it, and describeForAI shows it to the AI writing apps.
 * Paths are relative to the tenant's hostUrl (<Shell>/host/v1). Keep it in step with routes/host-api.ts.
 */
import type { ApiDescription } from "@graftweb/rootstock-protocol";

const json = (schema: Record<string, unknown>, description: string) => ({ description, content: { "application/json": { schema } } });
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const denied = {
  "403": json(ref("Error"), "The token lacks the scope. For a user: code BIZSNAP_PERMISSION_REQUIRED with permissions [\"host:<scope>\"], to pass on to the front end, which asks the user; for the app itself: E_FORBIDDEN."),
};

export const HOST_API: ApiDescription = {
  format: "openapi",
  document: {
    openapi: "3.1.0",
    info: {
      title: "BizSnap host API",
      version: "1",
      description:
        "The BizSnap host's directory and push API for app backends: env.RS.host().fetch(path), or @bizsnap/server-sdk. Each operation needs a host scope (host:<scope>) that the app's grant and the user's roles both allow; every user has host:users.read and host:org.read.",
    },
    paths: {
      "/users": {
        get: {
          operationId: "listUsers",
          summary: "Search the user directory, or get users by id",
          description: "Scope users.read. With ids, the users of those ids (at most 100), not paged; else the users whose name, login or email contains q, by login, a page at a time.",
          parameters: [
            { name: "q", in: "query", schema: { type: "string" }, description: "Part of a name, login or email." },
            { name: "ids", in: "query", schema: { type: "string" }, description: "User ids, comma separated (at most 100)." },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
            { name: "cursor", in: "query", schema: { type: "string" }, description: "The cursor of the previous page." },
          ],
          responses: { "200": json(ref("UserPage"), "A page of users."), ...denied },
        },
      },
      "/users/{id}": {
        get: {
          operationId: "getUser",
          summary: "One user of the directory",
          description: "Scope users.read.",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": json(ref("DirectoryUser"), "The user."), ...denied, "404": json(ref("Error"), "No such user.") },
        },
      },
      "/org-units": {
        get: {
          operationId: "listOrgUnits",
          summary: "The organization units",
          description: "Scope org.read. Every unit, by name; parentId makes the tree.",
          responses: { "200": json({ type: "object", required: ["items"], properties: { items: { type: "array", items: ref("OrgUnit") } } }, "The units."), ...denied },
        },
      },
      "/push": {
        post: {
          operationId: "push",
          summary: "Send live events to users (platform app only)",
          description: "Scope push. Only bizsnap.platform calls it, as itself (not for a user); other apps send notifications through the platform app (notify.send).",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["events"],
                  properties: {
                    events: {
                      type: "array",
                      maxItems: 500,
                      items: { type: "object", required: ["userId", "event"], properties: { userId: { type: "string" }, event: { type: "string", enum: ["notification", "prefs.changed"] }, data: {} } },
                    },
                  },
                },
              },
            },
          },
          responses: { "202": { description: "Sent to the users' open sessions." }, "400": json(ref("Error"), "Not { events: [...] }."), ...denied },
        },
      },
    },
    components: {
      schemas: {
        DirectoryUser: {
          type: "object",
          required: ["id", "name", "status"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            email: { type: "string" },
            avatarUrl: { type: "string" },
            orgUnits: { type: "array", items: { type: "string" }, description: "Ids of the user's organization units." },
            status: { type: "string", enum: ["active", "disabled"] },
          },
        },
        UserPage: { type: "object", required: ["items"], properties: { items: { type: "array", items: ref("DirectoryUser") }, cursor: { type: "string", description: "Present when there are more: pass it as ?cursor=." } } },
        OrgUnit: { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" }, parentId: { type: "string" } } },
        Error: {
          type: "object",
          required: ["error"],
          properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, permissions: { type: "array", items: { type: "string" } } } } },
        },
      },
    },
  },
};
