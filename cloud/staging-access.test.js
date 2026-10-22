import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagingAccess } from './staging-access.js';
import { createApp } from './app.js';

test('staging gate requires a strong key and rejects missing or wrong values', () => {
  assert.throws(() => stagingAccess('short'));
  const key = 'x'.repeat(40), allow = stagingAccess(key);
  assert.equal(allow({ headers: {} }), false);
  assert.equal(allow({ headers: { 'x-zneisung-staging-key': 'y'.repeat(40) } }), false);
  assert.equal(allow({ headers: { 'x-zneisung-staging-key': key } }), true);
});

test('staging gate protects API while health remains reachable', async t => {
  let calls = 0;
  const server = createApp({ auth: { login: async () => { calls++; return null; } }, store: {}, allowRequest: stagingAccess('x'.repeat(40)) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(url + '/health')).status, 200);
  assert.equal((await fetch(url + '/v1/auth/login', { method: 'POST', body: '{}' })).status, 403);
  assert.equal(calls, 0);
});
