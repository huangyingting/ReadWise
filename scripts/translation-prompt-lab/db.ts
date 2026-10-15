/**
 * Shared `better-sqlite3` access for the translation lab / production batch
 * script. The lab and `translate-articles.ts` open provider-dbs READ-ONLY
 * and write to separate stores. The explicitly writable `provider-worker.ts`
 * uses these helpers to fill existing provider-db `Translation` tables.
 */
import { createRequire } from "node:module";

export type SqliteStatement = {
  all: (...params: unknown[]) => unknown[];
  get: (...params: unknown[]) => unknown;
  run: (...params: unknown[]) => { changes: number; lastInsertRowid: number | bigint };
};

export type SqliteDatabase = {
  prepare: (sql: string) => SqliteStatement;
  exec: (sql: string) => void;
  transaction: <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => void;
  close: () => void;
  pragma: (sql: string) => unknown;
};

type DatabaseCtor = new (
  path: string,
  options?: { readonly?: boolean; fileMustExist?: boolean },
) => SqliteDatabase;

function loadDatabaseCtor(): DatabaseCtor {
  const require = createRequire(import.meta.url);
  return require("better-sqlite3") as DatabaseCtor;
}

export function openReadOnly(pathValue: string): SqliteDatabase {
  const Database = loadDatabaseCtor();
  return new Database(pathValue, { readonly: true, fileMustExist: true });
}

/** Opens (creating if needed) a database for writes, with WAL for concurrent-safe batch writes. */
export function openReadWrite(pathValue: string): SqliteDatabase {
  const Database = loadDatabaseCtor();
  const db = new Database(pathValue);
  db.pragma("journal_mode = WAL");
  return db;
}
