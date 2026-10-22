import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientAddress } from './client-address.js';

test('local mode ignores forged forwarding headers; Render mode requires one valid edge address', () => {
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.2', 'x-forwarded-for': '198.51.100.9' } };
  assert.equal(clientAddress(req), '127.0.0.1');
  assert.equal(clientAddress(req, true), '203.0.113.2');
  req.headers['cf-connecting-ip'] = '203.0.113.2, 198.51.100.9';
  assert.equal(clientAddress(req, true), null);
  delete req.headers['cf-connecting-ip'];
  assert.equal(clientAddress(req, true), null);
});
