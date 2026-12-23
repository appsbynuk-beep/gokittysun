'use strict';
/**
 * Durable storage for GO Manager on SQLite (Node's built-in node:sqlite).
 * One table per collection (id + JSON document). Everything is also cached in memory
 * so reads are instant; every write goes to SQLite inside a transaction first.
 */
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const COLLECTIONS = ['settings', 'products', 'members', 'orders', 'payments', 'expenses', 'notifications', 'vouchers', 'testimonials', 'waitlist', 'suppliers', 'purchases'];

function createSqliteStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'go-manager.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(`CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);`);

  const cache = {};
  const stmts = {};
  for (const c of COLLECTIONS) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${c} (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    cache[c] = new Map();
    for (const row of db.prepare(`SELECT id, data FROM ${c}`).all()) cache[c].set(row.id, JSON.parse(row.data));
    stmts[c] = {
      put: db.prepare(`INSERT INTO ${c} (id, data, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`),
      del: db.prepare(`DELETE FROM ${c} WHERE id = ?`)
    };
  }
  const check = (c) => { if (!cache[c]) throw new Error(`Unknown collection ${c}`); };

  let depth = 0;
  let pending = null; // cache changes applied only after COMMIT
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const store = {
    list(c) { check(c); const out = [...cache[c].values()].map(clone); if (pending) applyPendingTo(c, out); return out; },
    get(c, id) {
      check(c);
      if (pending && pending.has(`${c}\u0000${id}`)) { const v = pending.get(`${c}\u0000${id}`); return v ? clone(v) : null; }
      const v = cache[c].get(String(id));
      return v ? clone(v) : null;
    },
    put(c, obj) {
      check(c);
      if (!obj || !obj.id) throw new Error('Document needs an id');
      stmts[c].put.run(String(obj.id), JSON.stringify(obj));
      if (pending) pending.set(`${c}\u0000${obj.id}`, clone(obj)); else cache[c].set(String(obj.id), clone(obj));
    },
    remove(c, id) {
      check(c);
      stmts[c].del.run(String(id));
      if (pending) pending.set(`${c}\u0000${id}`, null); else cache[c].delete(String(id));
    },
    batch(fn) {
      if (depth > 0) return fn();
      depth++;
      pending = new Map();
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        for (const [key, v] of pending) {
          const [c, id] = key.split('\u0000');
          if (v) cache[c].set(id, v); else cache[c].delete(id);
        }
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      } finally {
        pending = null;
        depth--;
      }
    },
    db
  };

  function applyPendingTo(c, arr) {
    for (const [key, v] of pending) {
      const [col, id] = key.split('\u0000');
      if (col !== c) continue;
      const i = arr.findIndex((x) => String(x.id) === id);
      if (v && i >= 0) arr[i] = clone(v);
      else if (v) arr.push(clone(v));
      else if (i >= 0) arr.splice(i, 1);
    }
  }

  return store;
}

module.exports = { createSqliteStore };
