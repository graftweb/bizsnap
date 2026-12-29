import { readFileSync } from "node:fs";
import { SHELL_CONTRACTS } from "@bizsnap/sdk";
import { describe, expect, it } from "vitest";
import { contractSources } from "../src/graft/contract-sources";

const source = readFileSync(new URL("../../../packages/sdk/src/contracts.ts", import.meta.url), "utf8");

describe("contractSources", () => {
  it("cuts the SDK's contracts.ts into one source per contract, with its types", () => {
    const s = contractSources(source);
    expect([...s.keys()]).toEqual(SHELL_CONTRACTS.map((c) => c.namespace));
    expect(s.get("bizsnap.user")).toContain("export interface UserInfo");
    expect(s.get("bizsnap.nav")).toContain("export interface NavOptions");
    expect(s.get("bizsnap.nav")).not.toContain("UserInfo {");
    expect(s.get("bizsnap.widget")!.trimEnd().endsWith("});")).toBe(true);
  });
});
