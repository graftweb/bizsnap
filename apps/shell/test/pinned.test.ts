import { describe, expect, it } from "vitest";
import { movePinned, stepPinned } from "../src/layout/pinned";

describe("pinned shortcuts", () => {
  it("moves a key before or after another", () => {
    expect(movePinned(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(movePinned(["a", "b", "c"], "a", "c", true)).toEqual(["b", "c", "a"]);
    expect(movePinned(["a", "b"], "a", "x")).toEqual(["a", "b"]);
  });

  it("steps among the visible keys and keeps the hidden ones", () => {
    // "gone" is pinned but its shortcut is not in the catalog any more.
    expect(stepPinned(["a", "gone", "b"], ["a", "b"], "a", 1)).toEqual(["gone", "b", "a"]);
    expect(stepPinned(["a", "gone", "b"], ["a", "b"], "b", -1)).toEqual(["b", "a", "gone"]);
    expect(stepPinned(["a", "b"], ["a", "b"], "a", -1)).toEqual(["a", "b"]);
  });
});
