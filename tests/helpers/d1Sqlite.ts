// Minimal Cloudflare D1 + KV stand-ins for tests, backed by Node's built-in SQLite.
import { DatabaseSync } from 'node:sqlite';
import type { D1DatabaseLike, D1PreparedStatementLike, KvNamespaceLike } from '../../functions/api/_shared';

export function createD1(): D1DatabaseLike & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const prep = (sql: string, binds: unknown[] = []): D1PreparedStatementLike => {
    const args = () => binds.map((b) => (b === undefined ? null : typeof b === 'boolean' ? Number(b) : b)) as never[];
    return {
      bind: (...v: unknown[]) => prep(sql, v),
      first: async <T,>() => ((raw.prepare(sql).get(...args()) as T) ?? null),
      all: async <T,>() => ({ results: raw.prepare(sql).all(...args()) as T[] }),
      run: async () => raw.prepare(sql).run(...args()),
    };
  };
  return {
    raw,
    prepare: (sql) => prep(sql),
    batch: async (stmts) => {
      raw.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export function createKv(): KvNamespaceLike & { store: Map<string, Uint8Array> } {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    get: async (k) => {
      const v = store.get(k);
      return v ? (v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer) : null;
    },
    put: async (k, v) => {
      store.set(k, v instanceof Uint8Array ? v : new Uint8Array(v));
    },
    delete: async (k) => {
      store.delete(k);
    },
  };
}
