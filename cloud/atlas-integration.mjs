// Integration check uses a fresh random database and removes only that database.
import { randomBytes } from 'node:crypto';
import { setServers } from 'node:dns';
import { isIP } from 'node:net';
import { MongoClient } from 'mongodb';
import { diagnoseAtlas } from './atlas-diagnostic.js';

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set.');
  process.exitCode = 1;
} else {
  // Atlas Free limits database names to 38 bytes; this ASCII name is exactly 38.
  const dbName = 'zneisung_test_' + randomBytes(12).toString('hex');
  let server, mongo, cleanupClient;
  try {
    if (process.env.ATLAS_DNS_SERVER) {
      if (!isIP(process.env.ATLAS_DNS_SERVER)) throw new Error('Invalid DNS server');
      setServers([process.env.ATLAS_DNS_SERVER]);
    }
    process.env.MONGODB_DATABASE = dbName;
    process.env.PORT = '0';
    ({ mongo, server } = await import('./server.js'));
    const root = `http://127.0.0.1:${server.address().port}`;
    const call = (path, method, body, token) => fetch(root + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const expect = (condition, stage) => { if (!condition) throw new Error(`Test failed at ${stage}`); };
    const credentials = { email: 'atlas-test@example.invalid', username: 'atlas_test', password: randomBytes(18).toString('hex') };
    expect((await call('/v1/auth/register', 'POST', credentials)).status === 200, 'registration');
    const login = await call('/v1/auth/login', 'POST', credentials);
    expect(login.status === 200, 'login');
    const token = (await login.json()).token;
    expect(typeof token === 'string', 'session');
    const data = { playlists: [{ id: 'test', name: 'Atlas test', tracks: [] }], favorites: [], history: [] };
    expect((await call('/v1/me/library', 'PUT', { version: 0, data }, token)).status === 200, 'library write');
    expect((await call('/v1/me/library', 'PUT', { version: 0, data }, token)).status === 409, 'version conflict');
    const saved = await (await call('/v1/me/library', 'GET', undefined, token)).json();
    expect(saved.version === 1 && saved.data.playlists[0]?.name === 'Atlas test', 'library read');
    expect((await call('/v1/me/profile', 'PUT', { name: 'Test', bio: '', public: true, avatar: '' }, token)).status === 200, 'profile update');
    expect((await call('/v1/profiles?username=atlas_test', 'GET', undefined, token)).status === 200, 'profile lookup');
    expect((await call('/v1/auth/logout', 'POST', {}, token)).status === 200, 'logout');
    expect((await call('/v1/me', 'GET', undefined, token)).status === 401, 'session revocation');
    for (let i = 0; i < 4; i++) expect((await call('/v1/auth/register', 'POST', credentials)).status === 200, 'registration rate setup');
    expect((await call('/v1/auth/register', 'POST', credentials)).status === 429, 'registration rate limit');
    console.log('Atlas account, profile, library, conflict, logout and rate limit checks passed.');
  } catch (error) {
    const stage = /^Test failed at [a-z ]+$/.test(error.message || '') ? error.message : `Connection/setup category: ${diagnoseAtlas(error)}`;
    console.error(`Atlas integration check failed. ${stage}`);
    process.exitCode = 1;
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    try {
      // Even a failed startup may have created collections in the random test database.
      cleanupClient = mongo || new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
      if (!mongo) await cleanupClient.connect();
      await cleanupClient.db(dbName).dropDatabase();
      console.log('Temporary test database cleaned up.');
    } catch (_) {
      console.error(`Cleanup could not be confirmed for temporary database ${dbName}. Check Atlas before removing it.`);
      process.exitCode = 1;
    } finally { if (cleanupClient) await cleanupClient.close(); }
  }
}
