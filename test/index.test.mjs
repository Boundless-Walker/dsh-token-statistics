import test from 'node:test';
import assert from 'node:assert/strict';

import * as host from '../lib/index.js';

test('Host 入口：只依赖 connection，注册完整同源路由', () => {
  assert.equal(host.name, 'token-statistics');
  assert.deepEqual(Array.from(host.inject), ['connection']);

  const routes = [];
  const effects = [];
  let injectedDeps = null;
  const ctx = {
    effect(fn, label) {
      effects.push(label);
      return fn();
    },
    inject(deps, fn) {
      injectedDeps = deps;
      const inner = {
        deepseekAccount: undefined,
        get(name) {
          if (name === 'deepseekAccount') return undefined;
          throw new Error(`unexpected service lookup: ${name}`);
        },
        effect(fn, label) {
          effects.push(label);
          return fn();
        },
        connection: {
          fetch: {
            register(route) {
              routes.push(route);
              return () => {};
            },
          },
        },
      };
      fn(inner);
    },
  };

  host.apply(ctx);
  assert.deepEqual(Array.from(injectedDeps), ['connection']);
  assert.deepEqual(routes.map(route => `${route.methods.join(',')} ${route.path}`), [
    'GET /api/token-statistics/snapshot',
    'GET /api/token-statistics/state',
    'POST /api/token-statistics/sync',
    'POST /api/token-statistics/sync/cancel',
    'POST /api/token-statistics/preferences',
    'POST /api/token-statistics/storage/validate',
    'POST /api/token-statistics/storage/migrate',
    'POST /api/token-statistics/storage/restore-default',
  ]);
  for (const route of routes) {
    assert.equal(route.requestBody, 'buffered');
    assert.equal(typeof route.fetch, 'function');
  }
  assert.ok(effects.includes('token-statistics: service'));
});