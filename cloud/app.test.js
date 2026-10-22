import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app.js';
import { clientAddress } from './client-address.js';

test('accounts isolate libraries, reject conflicts, and publish only opted-in profile fields', async (t) => {
  const users = new Map();
  const store = {
    async getUser(sub) {
      if (!users.has(sub)) users.set(sub, { publicId: sub === 'alice' ? 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' : 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', profile: { name: '', bio: '', public: false }, library: { version: 0, data: { playlists: [], favorites: [], history: [] } } });
      return users.get(sub);
    },
    async publicProfile(id) { const u = [...users.values()].find(x => x.publicId === id && x.profile.public); return u ? { id, name: u.profile.name, bio: u.profile.bio, avatar: u.profile.avatar || '' } : null; },
    async publicProfileByUsername(username) { const u = users.get(username); return u?.profile.public ? { id: u.publicId, username, name: u.profile.name, bio: u.profile.bio, avatar: u.profile.avatar || '' } : null; },
    async updateProfile(sub, profile) { users.get(sub).profile = profile; },
    async updateLibrary(sub, version, data) { const u = users.get(sub); if (u.library.version !== version) return false; u.library = { version: version + 1, data }; return true; },
  };
  const server = createApp({ store, auth: { verifyToken: async token => { if (!['alice', 'bob'].includes(token)) throw Error(); return { sub: token }; } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const root = `http://127.0.0.1:${server.address().port}`;
  const request = (path, token, method = 'GET', data) => fetch(root + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  assert.equal((await request('/v1/me/library')).status, 401);
  assert.equal((await request('/v1/me/library', 'invalid')).status, 401);
  const me = await (await request('/v1/me', 'alice')).json();
  assert.equal((await request(`/v1/profiles/${me.id}`)).status, 404);
  assert.equal((await request('/v1/profiles?username=alice')).status, 401);
  assert.equal((await request('/v1/profiles?username=alice', 'bob')).status, 404);
  assert.equal((await request('/v1/profiles?username=bad!', 'bob')).status, 400);
  const data = { playlists: [{ name: 'Private music' }], favorites: [], history: [] };
  assert.equal((await request('/v1/me/library', 'alice', 'PUT', { version: 0, data })).status, 200);
  assert.equal((await request('/v1/me/library', 'alice', 'PUT', { version: 0, data })).status, 409);
  assert.deepEqual((await (await request('/v1/me/library', 'bob')).json()).data.playlists, []);
  assert.equal((await request('/v1/me/profile', 'alice', 'PATCH', { name: 'Alice', bio: 'Hello', public: true })).status, 200);
  const profile = await (await request(`/v1/profiles/${me.id}`)).json();
  assert.deepEqual(profile, { id: me.id, name: 'Alice', bio: 'Hello', avatar: '' });
  const found = await (await request('/v1/profiles?username=ALICE', 'bob')).json();
  assert.deepEqual(found, { ...profile, username: 'alice' });
  assert.equal((await request('/v1/me/profile', 'alice', 'PATCH', { name: 'Alice', bio: '', public: true, avatar: 'data:image/svg+xml;base64,AAAA' })).status, 400);
  assert.equal((await request('/v1/me/profile', 'alice', 'PATCH', { name: 'Alice', bio: '', public: true, avatar: 'data:image/jpeg;base64,/9j/2Q==' })).status, 200);
  assert.equal((await (await request(`/v1/profiles/${me.id}`)).json()).avatar, 'data:image/jpeg;base64,/9j/2Q==');
  assert.equal((await request('/v1/me/profile', 'alice', 'PUT', { name: 'Alice', bio: '', public: false })).status, 200);
  assert.equal((await request('/v1/profiles?username=alice', 'bob')).status, 404);
  assert.equal((await (await request('/v1/me/library', 'alice')).json()).data.playlists[0].name, 'Private music');
});

test('auth rate limit rejects attempts before invoking authentication', async (t) => {
  let calls = 0;
  const server = createApp({ store: {}, auth: { login: async () => { calls++; return null; } }, limitAuth: async () => false });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/auth/login`, { method: 'POST', body: '{}' });
  assert.equal(response.status, 429);
  assert.equal(calls, 0);
});

test('Render-mode authentication rejects absent client address before invoking authentication', async (t) => {
  let calls = 0;
  const server = createApp({ store: {}, auth: { login: async () => { calls++; return null; } }, getClientAddress: req => clientAddress(req, true) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/auth/login`, { method: 'POST', body: '{}' });
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});
