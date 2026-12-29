/** Just enough semver for package requirements: x.y.z versions and "*", "^", "~", ">=", ">", "<=", "<", "=" ranges joined by spaces and "||". */
type V = [number, number, number, string];

export function parseVersion(v: string): V | undefined {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ""] : undefined;
}

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  if (x[3] === y[3]) return 0;
  if (x[3] === "") return 1;
  if (y[3] === "") return -1;
  return x[3] < y[3] ? -1 : 1;
}

function partial(v: string): { v: string; parts: number } | undefined {
  const m = /^(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?$/.exec(v);
  if (!m) return undefined;
  const parts = [m[1], m[2], m[3]].filter((p) => p !== undefined && p !== "x" && p !== "*").length;
  const nums = [m[1], m[2] && /\d/.test(m[2]) ? m[2] : "0", m[3] && /\d/.test(m[3]) ? m[3] : "0"];
  return { v: nums.join(".") + (m[4] ?? ""), parts };
}

function bump(v: string, part: number): string {
  const p = parseVersion(v)!;
  const n = [p[0], p[1], p[2]];
  n[part] = n[part]! + 1;
  for (let i = part + 1; i < 3; i++) n[i] = 0;
  return n.join(".") + "-0";
}

function comparator(c: string, version: string): boolean {
  if (c === "*" || c === "") return true;
  const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(c)!;
  const op = m[1] ?? "";
  const p = partial(m[2]!);
  if (!p) return false;
  const cmp = compareVersions(version, p.v);
  switch (op) {
    case ">=":
      return cmp >= 0;
    case ">":
      return cmp > 0;
    case "<=":
      return cmp <= 0;
    case "<":
      return cmp < 0;
    case "^": {
      const b = parseVersion(p.v)!;
      const part = b[0] > 0 || p.parts === 1 ? 0 : b[1] > 0 || p.parts === 2 ? 1 : 2;
      return cmp >= 0 && compareVersions(version, bump(p.v, part)) < 0;
    }
    case "~":
      return cmp >= 0 && compareVersions(version, bump(p.v, p.parts === 1 ? 0 : 1)) < 0;
    default:
      return p.parts === 3 ? cmp === 0 : cmp >= 0 && compareVersions(version, bump(p.v, p.parts - 1)) < 0;
  }
}

/** Whether a version is in a range. */
export function satisfies(version: string, range: string): boolean {
  if (!parseVersion(version)) return false;
  return range.split("||").some((part) =>
    part
      .trim()
      .split(/\s+/)
      .every((c) => comparator(c, version)),
  );
}
