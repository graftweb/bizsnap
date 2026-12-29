import { describe, expect, it } from "vitest";
import { hashPassword, seal, unseal, verifyPassword, DUMMY_PASSWORD_HASH } from "../src/crypto.js";

describe("crypto", () => {
  it("hashes and verifies passwords", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).toMatch(/^pbkdf2-sha256\$100000\$/);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("anything", DUMMY_PASSWORD_HASH)).toBe(false);
  });

  it("seals per tenant", async () => {
    const kek = "x".repeat(40);
    const s = await seal(kek, "acme", "secret");
    expect(await unseal(kek, "acme", s)).toBe("secret");
    await expect(unseal(kek, "other", s)).rejects.toThrow();
  });
});
