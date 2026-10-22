import { MongoClient } from 'mongodb';
import argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { clientAddress } from './client-address.js';
import { stagingAccess } from './staging-access.js';

const { MONGODB_URI, PORT = '8080', MONGODB_DATABASE = 'zneisung' } = process.env;
const renderPublic = process.env.ZNEISUNG_RENDER_PUBLIC === '1';
if (renderPublic && (process.env.RENDER !== 'true' || process.env.RENDER_SERVICE_TYPE !== 'web')) throw new Error('Render public mode requires a Render web service');
const allowRequest = renderPublic ? stagingAccess(process.env.ZNEISUNG_STAGING_KEY) : () => true;
if (!MONGODB_URI) throw new Error('MONGODB_URI must be configured on the server');
const mongo = new MongoClient(MONGODB_URI);
let server;
try {
await mongo.connect();
const users = mongo.db(MONGODB_DATABASE).collection('users');
await users.createIndex({ publicId: 1 }, { unique: true });
await users.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
await users.createIndex({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });
const sessions = mongo.db(MONGODB_DATABASE).collection('sessions');
await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const limits = mongo.db(MONGODB_DATABASE).collection('auth_limits');
await limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
async function limitAuth(address, route) {
  const interval = 15 * 60 * 1000;
  const windowStart = Math.floor(Date.now() / interval) * interval;
  const id = createHash('sha256').update(`${route}|${address}|${windowStart}`).digest('hex');
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowStart + interval * 2) } };
  let result;
  try { result = await limits.findOneAndUpdate({ _id: id }, update, { upsert: true, returnDocument: 'after' }); }
  catch (err) {
    if (err.code !== 11000) throw err;
    result = await limits.findOneAndUpdate({ _id: id }, { $inc: { count: 1 } }, { returnDocument: 'after' });
  }
  return result.count <= (route.endsWith('/register') ? 5 : 20);
}
const passwordOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const dummyHash = await argon2.hash('this is not an account password', passwordOptions);
const store = {
  async getUser(id) { return users.findOne({ _id: id }); },
  async accountExists(email, username) { return !!(await users.findOne({ $or: [{ email }, { username }] }, { projection: { _id: 1 } })); },
  async createAccount({ id, email, username, passwordHash }) {
    await users.insertOne({ _id: id, publicId: id, email, username, passwordHash,
      profile: { name: username, bio: '', public: false },
      library: { version: 0, data: { playlists: [], favorites: [], history: [] } } });
  },
  async findAccount(email) { return users.findOne({ email }); },
  async createSession(tokenHash, userId, expiresAt) { await sessions.insertOne({ _id: tokenHash, userId, expiresAt }); },
  async findSession(tokenHash, now) { return sessions.findOne({ _id: tokenHash, expiresAt: { $gt: now } }); },
  async deleteSession(tokenHash) { await sessions.deleteOne({ _id: tokenHash }); },
  async publicProfile(publicId) {
    const doc = await users.findOne({ publicId, 'profile.public': true }, { projection: { _id: 0, publicId: 1, profile: 1 } });
    return doc ? { id: doc.publicId, name: doc.profile.name, bio: doc.profile.bio, avatar: doc.profile.avatar || '' } : null;
  },
  async publicProfileByUsername(username) {
    const doc = await users.findOne({ username, 'profile.public': true }, { projection: { _id: 0, publicId: 1, username: 1, profile: 1 } });
    return doc ? { id: doc.publicId, username: doc.username, name: doc.profile.name, bio: doc.profile.bio, avatar: doc.profile.avatar || '' } : null;
  },
  async updateProfile(sub, profile) { await users.updateOne({ _id: sub }, { $set: { profile } }); },
  async updateLibrary(sub, version, data) {
    const result = await users.updateOne({ _id: sub, 'library.version': version }, { $set: { 'library.data': data }, $inc: { 'library.version': 1 } });
    return result.modifiedCount === 1;
  },
};
const passwords = {
  hash: value => argon2.hash(value, passwordOptions),
  verify: (hash, value) => argon2.verify(hash || dummyHash, value),
};
const auth = createAuth({ store, passwords });
// This prototype is deliberately local-only pending verification, recovery and abuse controls.
server = createApp({ auth, store, limitAuth, getClientAddress: req => clientAddress(req, renderPublic), allowRequest });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(PORT), renderPublic ? '0.0.0.0' : '127.0.0.1', resolve); });
console.log(renderPublic ? 'ZNEISUNG API listening in Render public mode' : 'ZNEISUNG development API listening on localhost');
} catch (error) {
  await mongo.close();
  throw error;
}
export { mongo, server };
