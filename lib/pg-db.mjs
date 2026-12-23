/** Postgres adapter for lib/vercel-app.mjs (node-postgres). One small pool per warm instance. */
import pg from 'pg';

// BYTEA parameters must be Buffers.
const prep = (params) => params.map((v) => (ArrayBuffer.isView(v) && !Buffer.isBuffer(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v));

export function createPgDb(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
  pool.on('error', (e) => console.error('pg pool error', e.message));
  return {
    query: (text, params = []) => pool.query(text, prep(params)),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn((text, params = []) => client.query(text, prep(params)));
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { client.release(); }
    }
  };
}
