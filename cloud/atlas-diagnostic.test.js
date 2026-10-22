import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseAtlas } from './atlas-diagnostic.js';

test('categorizes connection problems without returning error messages', () => {
  assert.equal(diagnoseAtlas({ code: 13, message: 'secret' }), 'DATABASE_PERMISSIONS');
  assert.equal(diagnoseAtlas({ message: 'database name is too long' }), 'DATABASE_NAME');
  assert.equal(diagnoseAtlas({ code: 18, message: 'secret' }), 'AUTHENTICATION');
  assert.equal(diagnoseAtlas({ code: 'ENOTFOUND', message: 'secret' }), 'DNS');
  assert.equal(diagnoseAtlas({ name: 'MongoParseError', message: 'secret' }), 'URI_FORMAT');
  assert.equal(diagnoseAtlas({ cause: { message: 'TLS certificate failed secret' } }), 'TLS');
  assert.equal(diagnoseAtlas({ name: 'MongoServerSelectionError', reason: { servers: new Map([['node', { error: { code: 'ECONNREFUSED' } }]]) } }), 'NETWORK_OR_ATLAS_ACCESS');
  assert.equal(diagnoseAtlas({ message: 'secret' }), 'OTHER');
});
