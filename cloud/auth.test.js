import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from './auth.js';
import { BloomFilter } from './bloom.js';
import argon2 from 'argon2';

test('registration, uniqueness, sessions and Bloom false positives', async () => {
  const accounts = new Map(), sessions = new Map();
  let clock = 100000;
  const store = {
    async accountExists(email, username) { return [...accounts.values()].some(a => a.email === email || a.username === username); },
    async createAccount(a) {
      if (await this.accountExists(a.email, a.username)) throw Object.assign(new Error('duplicate'), { code: 11000 });
      accounts.set(a.email, { ...a, _id: a.id });
    },
    async findAccount(email) { return accounts.get(email); },
    async createSession(id, userId, expiresAt) { sessions.set(id, { userId, expiresAt }); },
    async findSession(id, now) { const s = sessions.get(id); return s && s.expiresAt > now ? s : null; },
    async deleteSession(id) { sessions.delete(id); },
  };
  const filter = new BloomFilter(8, 1);
  filter.data.fill(255); // every input is a false positive until inserted
  const passwords = { hash: async p => `hash:${p}`, verify: async (h, p) => h === `hash:${p}` };
  const auth = createAuth({ store, passwords, filter, now: () => clock });
  const input = { email: 'Alice@Example.com', username: 'Alice_1', password: 'a-long-password' };
  assert.equal((await auth.register(input)).status, 200);
  assert.equal(accounts.size, 1);
  await auth.register(input);
  assert.equal(accounts.size, 1);
  assert.equal(await auth.login({ ...input, password: 'wrong-password' }), null);
  const session = await auth.login(input);
  assert.ok(session.token);
  assert.equal((await auth.verifyToken(session.token)).sub, accounts.get('alice@example.com').id);
  assert.equal(sessions.has(session.token), false);
  await auth.logout(session.token);
  assert.equal(await auth.verifyToken(session.token), null);
  const second = await auth.login(input);
  clock += 8 * 24 * 60 * 60 * 1000;
  assert.equal(await auth.verifyToken(second.token), null);
});

test('Argon2id hashes and verifies passwords without storing the original', async () => {
  const password = 'a-long-test-password';
  const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  assert.ok(hash.startsWith('$argon2id$'));
  assert.ok(!hash.includes(password));
  assert.equal(await argon2.verify(hash, password), true);
  assert.equal(await argon2.verify(hash, 'a-different-password'), false);
});
