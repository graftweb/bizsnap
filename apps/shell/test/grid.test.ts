import { describe, expect, it } from "vitest";
import { clampSize, compact, firstFit, moveItem, overlaps, pixelsOf, resizeItem, rowsOf, type GridItem } from "../src/dashboard/grid";

const item = (id: string, x: number, y: number, w: number, h: number): GridItem => ({ id, x, y, w, h });
const noOverlap = (items: GridItem[]) => items.every((a, i) => items.every((b, j) => i === j || !overlaps(a, b)));

describe("grid", () => {
  it("floats items up and keeps them apart", () => {
    const out = compact([item("a", 0, 5, 4, 2), item("b", 0, 9, 4, 2), item("c", 4, 3, 4, 3)]);
    expect(out.map((i) => [i.id, i.x, i.y])).toEqual([
      ["a", 0, 0],
      ["c", 4, 0],
      ["b", 0, 2],
    ]);
    expect(noOverlap(out)).toBe(true);
  });

  it("moves an item and pushes the others out of its way", () => {
    const start = compact([item("a", 0, 0, 6, 2), item("b", 6, 0, 6, 2), item("c", 0, 2, 12, 2)]);
    const out = moveItem(start, "c", 0, 0);
    expect(out.find((i) => i.id === "c")).toMatchObject({ x: 0, y: 0 });
    expect(noOverlap(out)).toBe(true);
    expect(rowsOf(out)).toBe(4);
  });

  it("keeps a moved item inside the columns", () => {
    const out = moveItem([item("a", 0, 0, 4, 2)], "a", 11, -3);
    expect(out[0]).toMatchObject({ x: 8, y: 0 });
  });

  it("resizes within the widget's limits and the grid", () => {
    expect(clampSize(1, 20, { min: [3, 2], max: [6, 4] })).toEqual([3, 4]);
    expect(clampSize(20, 1)).toEqual([12, 2]);
    const out = resizeItem([item("a", 8, 0, 4, 2), item("b", 0, 2, 4, 2)], "a", 8, 3, { max: [12, 6] });
    expect(out.find((i) => i.id === "a")).toMatchObject({ w: 4, h: 3 });
    expect(noOverlap(out)).toBe(true);
  });

  it("finds the first free place", () => {
    expect(firstFit([item("a", 0, 0, 6, 2)], 6, 2)).toEqual({ x: 6, y: 0 });
    expect(firstFit([item("a", 0, 0, 12, 2)], 4, 2)).toEqual({ x: 0, y: 2 });
  });

  it("places cells in pixels: 80 px rows, 16 px gaps", () => {
    const p = pixelsOf({ x: 1, y: 1, w: 2, h: 2 }, 12 * 60 + 11 * 16);
    expect(p).toEqual({ left: 76, top: 96, width: 136, height: 176 });
  });
});
