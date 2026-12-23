'use strict';
/**
 * OPTIONAL: fills the database with sample products, members, orders, payments and expenses
 * so you can try every screen. Everything can be edited or deleted from the admin dashboard.
 *   npm run demo            (uses ./data, or DATA_DIR)
 */
const path = require('node:path');
const crypto = require('node:crypto');
const { createCore } = require('../core/logic');
const { createSqliteStore } = require('../server/store-sqlite');
const { buildDemo } = require('../core/demo-data');

const store = createSqliteStore(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
if (store.list('orders').length || store.list('products').length) {
  console.log('Database already has data — demo not added.');
  process.exit(0);
}
const core = createCore({ store, randomBytes: (n) => crypto.randomBytes(n) });
buildDemo(core, store).then(() => console.log('Demo data added ♡  Open /admin.html to explore.'));
