/** Small helpers over D1: one statement, positional parameters. */
export type SqlArg = string | number | null;

export async function first<T>(db: D1Database, sql: string, ...args: SqlArg[]): Promise<T | undefined> {
  return ((await db.prepare(sql).bind(...args).first<T>()) ?? undefined) as T | undefined;
}

export async function all<T>(db: D1Database, sql: string, ...args: SqlArg[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...args).all<T>()).results;
}

export async function run(db: D1Database, sql: string, ...args: SqlArg[]): Promise<number> {
  return (await db.prepare(sql).bind(...args).run()).meta.changes;
}

export const stmt = (db: D1Database, sql: string, ...args: SqlArg[]) => db.prepare(sql).bind(...args);

export function json<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined || text === "") return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
