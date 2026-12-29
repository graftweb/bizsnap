import type { Localized } from "../api/types";
import type { CatalogIndex } from "../catalog";

export type PaletteKind = "page" | "app" | "shortcut";

export interface PaletteItem {
  id: string;
  kind: PaletteKind;
  label: string;
  /** The package or group it belongs to. */
  detail?: string;
  path: string;
  iconUrl?: string;
}

/**
 * What the command palette offers: the Shell's pages, each package route (its app), and every shortcut, labelled in
 * the user's language.
 */
export function paletteItems(index: CatalogIndex, text: (v: Localized | undefined) => string, pages: { label: string; path: string }[]): PaletteItem[] {
  const out: PaletteItem[] = pages.map((p) => ({ id: "page:" + p.path, kind: "page", label: p.label, path: p.path }));
  for (const r of index.routes) {
    const pkg = index.packages.get(r.package);
    out.push({ id: "app:" + r.path, kind: "app", label: pkg ? text(pkg.name) : r.app, detail: r.path, path: r.path, ...(pkg?.iconUrl ? { iconUrl: pkg.iconUrl } : {}) });
  }
  for (const s of index.shortcuts) {
    const pkg = index.packages.get(s.package);
    const group = text(s.group);
    const name = pkg ? text(pkg.name) : s.package;
    const iconUrl = s.iconUrl ?? pkg?.iconUrl;
    out.push({ id: "shortcut:" + s.key, kind: "shortcut", label: text(s.title), detail: group ? name + " · " + group : name, path: s.path, ...(iconUrl ? { iconUrl } : {}) });
  }
  return out;
}

const MAX = 50;

/**
 * The items that match a query, best first: every word must appear in the label, the detail or the path; a label
 * that starts with the query, then one with a word starting with it, come before the rest.
 */
export function searchPalette(items: PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, MAX);
  const words = q.split(/\s+/);
  const scored: { item: PaletteItem; score: number; at: number }[] = [];
  items.forEach((item, at) => {
    const label = item.label.toLowerCase();
    const hay = label + " " + (item.detail ?? "").toLowerCase() + " " + item.path.toLowerCase();
    if (!words.every((w) => hay.includes(w))) return;
    const score = label.startsWith(q) ? 0 : label.split(/[\s/·-]+/).some((w) => w.startsWith(words[0]!)) ? 1 : label.includes(q) ? 2 : 3;
    scored.push({ item, score, at });
  });
  return scored
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .slice(0, MAX)
    .map((s) => s.item);
}
