import { describe, expect, it } from "vitest";
import { indexCatalog } from "../src/catalog";
import { appMayReach, shellPolicy } from "../src/graft/policy";
import { catalog, pkg } from "./fixtures";

const crm = pkg("acme.crm", {
  apps: [
    { appId: "acme.crm.web", version: "1", contentHash: "a", url: "/a", hasBackend: false },
    { appId: "acme.crm.admin", version: "1", contentHash: "b", url: "/b", hasBackend: false },
  ],
  requires: { packages: { "acme.contacts": "^1" } },
});
const index = indexCatalog(catalog(crm, pkg("acme.contacts"), pkg("acme.hr")));

describe("appMayReach", () => {
  it("allows the same package, drafts included", () => {
    expect(appMayReach(index, "acme.crm.web", "acme.crm.admin")).toBe(true);
    expect(appMayReach(index, "acme.crm.web--draft-1", "acme.crm.admin")).toBe(true);
  });

  it("allows a required package one way only", () => {
    expect(appMayReach(index, "acme.crm.web", "acme.contacts.web")).toBe(true);
    expect(appMayReach(index, "acme.contacts.web", "acme.crm.web")).toBe(false);
    expect(appMayReach(index, "acme.crm.web", "acme.hr.web")).toBe(false);
  });

  it("refuses apps the catalog does not know", () => {
    expect(appMayReach(index, "evil.web", "acme.crm.web")).toBe(false);
  });
});

describe("shellPolicy", () => {
  const policy = shellPolicy(() => index);
  const app = (appId: string) => ({ kind: "app", appId }) as never;

  it("answers synchronously with booleans", () => {
    expect(policy.canCall(app("acme.hr.web"), "acme.crm.web" as never, "x")).toBe(false);
    expect(policy.canCall(app("acme.hr.web"), "host" as never, "bizsnap.ui.toast")).toBe(true);
    expect(policy.canSubscribe(app("acme.hr.web"), "host", "x")).toBe(true);
    expect(policy.canSubscribe(app("acme.hr.web"), "*", "x")).toBe(false);
    expect(policy.canSubscribe(app("acme.hr.web"), app("acme.crm.web"), "x")).toBe(false);
  });
});
