/** Small helpers over D1: one statement, positional parameters. */
export type SqlArg = string | number | null;

/** D1's errors that a second try may not meet (its documentation lists them as safe to retry). */
export function isTransient(e: unknown): boolean {
  const m = (e as Error)?.message ?? "";
  return /Network connection lost|storage caused object to be reset|reset because its code was updated|transient issue|D1 DB is overloaded/i.test(m);
}

/** A read, tried once more after a transient error. Writes are not retried: the first try may have succeeded. */
async function read<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (!isTransient(e)) throw e;
    return await f();
  }
}

export async function first<T>(db: D1Database, sql: string, ...args: SqlArg[]): Promise<T | undefined> {
  return ((await read(() => db.prepare(sql).bind(...args).first<T>())) ?? undefined) as T | undefined;
}

export async function all<T>(db: D1Database, sql: string, ...args: SqlArg[]): Promise<T[]> {
  return (await read(() => db.prepare(sql).bind(...args).all<T>())).results;
}

export async function run(db: D1Database, sql: string, ...args: SqlArg[]): Promise<number> {
  return (await db.prepare(sql).bind(...args).run()).meta.changes;
}

export const stmt = (db: D1Database, sql: string, ...args: SqlArg[]) => db.prepare(sql).bind(...args);

/** Several reads in one round trip to D1: each statement's rows, in order. */
export async function reads(db: D1Database, statements: D1PreparedStatement[]): Promise<unknown[][]> {
  return (await read(() => db.batch(statements))).map((r) => r.results);
}

export function json<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined || text === "") return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
