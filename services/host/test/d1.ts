/*
 * A D1Database over node:sqlite, enough for the host's queries, with the migrations applied. D1 is SQLite with
 * foreign keys on; batch() is one transaction.
 */
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

type Arg = string | number | null;

export function createD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) db.exec(readFileSync(dir + name, "utf8"));

  const plain = <T>(row: unknown): T => (row && typeof row === "object" ? { ...(row as object) } : row) as T;

  class Statement {
    constructor(
      readonly sql: string,
      readonly args: Arg[] = [],
    ) {}
    bind(...args: Arg[]) {
      return new Statement(this.sql, args);
    }
    async first<T>(column?: string): Promise<T | null> {
      const row = db.prepare(this.sql).get(...this.args) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (column ? (row[column] ?? null) : plain(row)) as T;
    }
    async all<T>() {
      return this.allSync<T>();
    }
    allSync<T>() {
      const rows = db.prepare(this.sql).all(...this.args).map((r) => plain<T>(r));
      return { results: rows, success: true, meta: { changes: 0 } };
    }
    async run() {
      const r = db.prepare(this.sql).run(...this.args);
      return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    }
    async raw() {
      return db.prepare(this.sql).all(...this.args).map((r) => Object.values(r as object));
    }
  }

  return {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      db.exec("BEGIN");
      try {
        const out = statements.map((s) => s.allSync());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;
}
