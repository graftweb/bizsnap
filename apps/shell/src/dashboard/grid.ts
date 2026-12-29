/*
 * The dashboard's grid: 12 columns, rows of 80 px, 16 px apart. Items never overlap; after every change they float
 * up as far as they can (vertical compaction), so the layout has no holes the user did not leave on purpose.
 */

export const COLUMNS = 12;
export const ROW_PX = 80;
export const GAP_PX = 16;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GridItem extends Box {
  id: string;
}

export interface SizeLimits {
  min?: [number, number] | undefined;
  max?: [number, number] | undefined;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A size within the widget's limits, the handbook's bounds (2×2 to 12×8) and the grid. */
export function clampSize(w: number, h: number, limits: SizeLimits = {}): [number, number] {
  const [minW, minH] = limits.min ?? [2, 2];
  const [maxW, maxH] = limits.max ?? [COLUMNS, 8];
  return [clamp(Math.round(w), Math.max(1, minW), Math.min(COLUMNS, maxW)), clamp(Math.round(h), Math.max(1, minH), Math.max(minH, maxH))];
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Items in reading order: by row, then column. */
export function sorted<T extends GridItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
}

/**
 * Floats every item up as far as it goes, in reading order; `fixed` (the item being dragged) is placed first and
 * keeps its place, the others make room around it.
 */
export function compact<T extends GridItem>(items: readonly T[], fixed?: string): T[] {
  const placed: T[] = [];
  const pinned = fixed ? items.find((i) => i.id === fixed) : undefined;
  if (pinned) placed.push({ ...pinned });
  for (const item of sorted(items)) {
    if (item.id === fixed) continue;
    const next = { ...item, x: clamp(item.x, 0, COLUMNS - item.w) };
    next.y = 0;
    while (placed.some((p) => overlaps(p, next))) next.y++;
    placed.push(next);
  }
  return sorted(placed);
}

/** Moves an item to (x, y), pushing the others out of its way. */
export function moveItem<T extends GridItem>(items: readonly T[], id: string, x: number, y: number): T[] {
  return compact(
    items.map((i) => (i.id === id ? { ...i, x: clamp(Math.round(x), 0, COLUMNS - i.w), y: Math.max(0, Math.round(y)) } : i)),
    id,
  );
}

/** Resizes an item within its limits, pushing the others out of its way. */
export function resizeItem<T extends GridItem>(items: readonly T[], id: string, w: number, h: number, limits?: SizeLimits): T[] {
  return compact(
    items.map((i) => {
      if (i.id !== id) return i;
      const [cw, ch] = clampSize(w, h, limits);
      return { ...i, w: Math.min(cw, COLUMNS - i.x), h: ch };
    }),
    id,
  );
}

/** The first place, in reading order, where a box of w × h fits. */
export function firstFit(items: readonly Box[], w: number, h: number): { x: number; y: number } {
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= COLUMNS; x++) {
      if (!items.some((i) => overlaps(i, { x, y, w, h }))) return { x, y };
    }
  }
}

/** The number of rows the layout takes. */
export function rowsOf(items: readonly Box[]): number {
  return items.reduce((n, i) => Math.max(n, i.y + i.h), 0);
}

/** Cell position and size in pixels, for a grid of the given width. */
export function pixelsOf(box: Box, width: number): { left: number; top: number; width: number; height: number } {
  const col = (width - GAP_PX * (COLUMNS - 1)) / COLUMNS;
  return {
    left: box.x * (col + GAP_PX),
    top: box.y * (ROW_PX + GAP_PX),
    width: box.w * col + (box.w - 1) * GAP_PX,
    height: box.h * ROW_PX + (box.h - 1) * GAP_PX,
  };
}

/** The grid cell a pixel offset falls in (for dragging), and cells from a pixel size (for resizing). */
export function cellsOf(width: number, dx: number, dy: number): { x: number; y: number } {
  const col = (width - GAP_PX * (COLUMNS - 1)) / COLUMNS;
  return { x: Math.round(dx / (col + GAP_PX)), y: Math.round(dy / (ROW_PX + GAP_PX)) };
}
