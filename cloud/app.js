import { createServer } from 'node:http';

const MAX_BODY = 2 * 1024 * 1024;
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
};
async function readJson(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}
const validText = (value, max) => typeof value === 'string' && value.length <= max;
const validAvatar = value => {
  if (value === '') return true;
  if (typeof value !== 'string' || value.length > 140000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length), 'base64');
  return bytes.length <= 100000 && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
};
const validLibrary = (v) => v && typeof v === 'object' && !Array.isArray(v) &&
  ['playlists', 'favorites', 'history'].every(k => Array.isArray(v[k]) && v[k].length <= 10000);

// Authentication and storage are injected so security behavior can be tested offline.
export function createApp({ auth, store, limitAuth = async () => true, getClientAddress = req => req.socket.remoteAddress || null, allowRequest = () => true }) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
      if (!allowRequest(req)) return json(res, 403, { error: 'Service unavailable.' });
      if (req.method === 'POST' && (url.pathname === '/v1/auth/register' || url.pathname === '/v1/auth/login')) {
        const address = getClientAddress(req);
        if (!address) return json(res, 400, { error: 'Client address unavailable.' });
        if (!await limitAuth(address, url.pathname)) return json(res, 429, { error: 'Too many attempts. Please try again later.' });
      }
      if (req.method === 'POST' && url.pathname === '/v1/auth/register') {
        const body = await readJson(req);
        const result = await auth.register(body);
        return json(res, result.status, { message: result.message });
      }
      if (req.method === 'POST' && url.pathname === '/v1/auth/login') {
        const body = await readJson(req);
        const session = await auth.login(body);
        return session ? json(res, 200, session) : json(res, 401, { error: 'Invalid email or password' });
      }
      const publicMatch = url.pathname.match(/^\/v1\/profiles\/([0-9a-f-]{36})$/i);
      if (req.method === 'GET' && publicMatch) {
        const profile = await store.publicProfile(publicMatch[1]);
        return json(res, profile ? 200 : 404, profile || { error: 'Profile not found' });
      }
      const match = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
      if (!match) return json(res, 401, { error: 'Authentication required' });
      let identity;
      try { identity = await auth.verifyToken(match[1]); } catch { return json(res, 401, { error: 'Invalid or expired sign-in' }); }
      if (!identity?.sub) return json(res, 401, { error: 'Invalid or expired sign-in' });
      if (req.method === 'POST' && url.pathname === '/v1/auth/logout') { await auth.logout(match[1]); return json(res, 200, { ok: true }); }
      const user = await store.getUser(identity.sub);
      if (!user) return json(res, 401, { error: 'Invalid or expired sign-in' });
      if (req.method === 'GET' && url.pathname === '/v1/me') return json(res, 200, { profile: user.profile, id: user.publicId });
      if (req.method === 'GET' && url.pathname === '/v1/profiles') {
        const username = (url.searchParams.get('username') || '').trim().toLowerCase();
        if (!/^[a-z0-9_]{3,32}$/.test(username)) return json(res, 400, { error: 'Enter a valid username.' });
        const profile = await store.publicProfileByUsername(username);
        return json(res, profile ? 200 : 404, profile || { error: 'Public profile not found.' });
      }
      if ((req.method === 'PATCH' || req.method === 'PUT') && url.pathname === '/v1/me/profile') {
        const body = await readJson(req);
        const avatar = body?.avatar === undefined ? (user.profile.avatar || '') : body.avatar;
        if (!body || !validText(body.name, 80) || !validText(body.bio, 500) || typeof body.public !== 'boolean' || !validAvatar(avatar)) return json(res, 400, { error: 'Invalid profile or image' });
        const profile = { name: body.name.trim(), bio: body.bio.trim(), public: body.public, avatar };
        await store.updateProfile(identity.sub, profile);
        return json(res, 200, { profile, id: user.publicId });
      }
      if (req.method === 'GET' && url.pathname === '/v1/me/library') return json(res, 200, user.library);
      if (req.method === 'PUT' && url.pathname === '/v1/me/library') {
        const body = await readJson(req);
        if (!body || !Number.isSafeInteger(body.version) || body.version < 0 || !validLibrary(body.data)) return json(res, 400, { error: 'Invalid library or version' });
        const result = await store.updateLibrary(identity.sub, body.version, body.data);
        if (!result) return json(res, 409, { error: 'Library changed on another device. Fetch it before saving.' });
        return json(res, 200, { version: body.version + 1 });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 500, { error: err.status ? err.message : 'Server error' });
    }
  });
}
