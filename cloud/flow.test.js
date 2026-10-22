import { test } from 'node:test';
import assert from 'node:assert/strict';
import argon2 from 'argon2';
import { createAuth } from './auth.js';
import { createApp } from './app.js';

test('register, sign in, save and retrieve a private library, then sign out', async t => {
  const users = new Map(), sessions = new Map();
  const store = {
    async accountExists(email, username) { return [...users.values()].some(u => u.email === email || u.username === username); },
    async createAccount(a) {
      if (await this.accountExists(a.email, a.username)) throw Object.assign(new Error('duplicate'), { code: 11000 });
      users.set(a.id, { ...a, _id: a.id, publicId: a.id, profile: { name: a.username, bio: '', public: false }, library: { version: 0, data: { playlists: [], favorites: [], history: [] } } });
    },
    async findAccount(email) { return [...users.values()].find(u => u.email === email); },
    async createSession(id, userId, expiresAt) { sessions.set(id, { userId, expiresAt }); },
    async findSession(id, now) { const s = sessions.get(id); return s && s.expiresAt > now ? s : null; },
    async deleteSession(id) { sessions.delete(id); },
    async getUser(id) { return users.get(id); },
    async updateLibrary(id, version, data) { const user = users.get(id); if (user.library.version !== version) return false; user.library = { version: version + 1, data }; return true; },
    async updateProfile(id, profile) { users.get(id).profile = profile; },
    async publicProfileByUsername(username) { const user = [...users.values()].find(u => u.username === username && u.profile.public); return user ? { id: user.publicId, username, ...user.profile } : null; },
  };
  const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
  const dummy = await argon2.hash('dummy-password', options);
  const auth = createAuth({ store, passwords: { hash: p => argon2.hash(p, options), verify: (h, p) => argon2.verify(h || dummy, p) } });
  const server = createApp({ auth, store });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const root = `http://127.0.0.1:${server.address().port}`;
  const request = (path, method, body, token) => fetch(root + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const credentials = { email: 'listener@example.test', username: 'listener', password: 'test-password-123' };
  assert.equal((await request('/v1/auth/register', 'POST', credentials)).status, 200);
  const token = (await (await request('/v1/auth/login', 'POST', credentials)).json()).token;
  assert.ok(token);
  const data = { playlists: [{ id: 'pl_test', name: 'Music', tracks: [] }], favorites: [], history: [] };
  assert.equal((await request('/v1/me/library', 'PUT', { version: 0, data }, token)).status, 200);
  assert.deepEqual((await (await request('/v1/me/library', 'GET', undefined, token)).json()).data, data);
  assert.equal((await request('/v1/me/profile', 'PUT', { name: 'Listener', bio: 'Hello', public: true, avatar: '' }, token)).status, 200);
  assert.equal((await (await request('/v1/profiles?username=listener', 'GET', undefined, token)).json()).name, 'Listener');
  assert.equal((await request('/v1/auth/logout', 'POST', {}, token)).status, 200);
  assert.equal((await request('/v1/me/library', 'GET', undefined, token)).status, 401);
});
