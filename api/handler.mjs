/**
 * Vercel entry: every /api/* and /files/* request is rewritten here (see vercel.json).
 * Pages in public/ are served by Vercel as static files.
 */
import { createVercelApp } from '../lib/vercel-app.mjs';
import { createPgDb } from '../lib/pg-db.mjs';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const env = { ...process.env, DATABASE_URL: url };
const app = createVercelApp({ db: url ? createPgDb(url) : { query: async () => { throw new Error('no db'); }, tx: async () => { throw new Error('no db'); } }, env });

export const config = { maxDuration: 30 };

export default {
  fetch(request) {
    const u = new URL(request.url);
    // After the rewrite the original path is kept in ?__p (in case the platform reports the rewritten URL).
    let p = u.pathname;
    if (p === '/api/handler' && u.searchParams.has('__p')) { p = '/' + u.searchParams.get('__p'); }
    if (u.searchParams.has('__p')) {
      u.searchParams.delete('__p');
      request = new Request(u.toString(), request);
    }
    return app.handle(request, p);
  }
};
