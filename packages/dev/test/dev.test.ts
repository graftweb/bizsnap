import { describe, expect, it } from "vitest";
import { Audit, Nav, Perm, Ui, User, Widget } from "@bizsnap/sdk";
import { devShell } from "@bizsnap/dev";

describe("devShell", () => {
  it("implements every method of the Shell's contracts", () => {
    const { methods } = devShell({ toolbar: false });
    for (const c of [User, Nav, Ui, Perm, Audit, Widget]) for (const m of Object.values(c.methods)) expect(methods[m.name], m.name).toBeTypeOf("function");
  });

  it("answers with the given user, permissions and context", async () => {
    const { methods, context } = devShell({ toolbar: false, user: { name: "Ann" }, granted: ["app:crm:*"], params: { a: 1 }, locale: "en" });
    expect((await methods[User.methods.me.name]!()) as { name: string }).toMatchObject({ name: "Ann", locale: "en" });
    expect(await methods[Perm.methods.check.name]!(["app:crm:deals.read", "host:users.read"])).toEqual({ "app:crm:deals.read": true, "host:users.read": false });
    expect(await methods[Nav.methods.hrefFor.name]!({ path: "/crm/1" })).toBe("/crm/1");
    expect(context).toMatchObject({ params: { a: 1 }, locale: "en", theme: { mode: "light", tokens: { "--bs-density": "comfortable" } } });
  });
});
