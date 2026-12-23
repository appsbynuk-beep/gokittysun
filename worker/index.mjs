/**
 * Cloudflare Workers entry for GO Manager.
 * - Pages (public/) are served as static assets by Cloudflare.
 * - /api/* and /files/* go to one SQLite-backed Durable Object that holds the whole database.
 */
import { DurableObject } from 'cloudflare:workers';
import { createApp } from './app.mjs';

export class GoDB extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.app = createApp({ sql: ctx.storage.sql, transactionSync: (fn) => ctx.storage.transactionSync(fn), env });
  }
  fetch(request) {
    return this.app.handle(request);
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/') || pathname.startsWith('/files/')) {
      return env.GODB.get(env.GODB.idFromName('go-manager')).fetch(request);
    }
    if (pathname === '/admin/') return Response.redirect(new URL('/admin', request.url).href, 302);
    return env.ASSETS.fetch(request);
  }
};
