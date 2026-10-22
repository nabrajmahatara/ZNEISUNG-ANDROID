import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BloomFilter } from './bloom.js';

const digest = token => createHash('sha256').update(token).digest('hex');
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validUsername = username => /^[a-z0-9_]{3,32}$/.test(username);
const validPassword = password => typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password, 'utf8') <= 1024;
const GENERIC = 'If registration can be completed, the account has been created.';

export function createAuth({ store, passwords, filter = new BloomFilter(), now = () => Date.now() }) {
  return {
    async register(body) {
      const email = normalize(body?.email), username = normalize(body?.username), password = body?.password;
      if (!validEmail(email) || !validUsername(username) || !validPassword(password)) return { status: 400, message: 'Use a valid email, a 3–32 character username (letters, numbers, underscores), and a password of at least 12 characters.' };
      // Hash even when the advisory filter finds a duplicate, to avoid an obvious
      // timing difference between existing and available accounts.
      const passwordHash = await passwords.hash(password);
      // The filter can be stale or return false positives. A positive is confirmed by the database;
      // a negative never bypasses the database's unique indexes on insert.
      if (filter.mightContain(`e:${email}`) || filter.mightContain(`u:${username}`)) {
        if (await store.accountExists(email, username)) return { status: 200, message: GENERIC };
      }
      const id = randomUUID();
      try {
        await store.createAccount({ id, email, username, passwordHash });
        filter.add(`e:${email}`); filter.add(`u:${username}`);
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
      return { status: 200, message: GENERIC };
    },
    async login(body) {
      const email = normalize(body?.email), password = body?.password;
      if (!validEmail(email) || !validPassword(password)) return null;
      const account = await store.findAccount(email);
      const good = await passwords.verify(account?.passwordHash, password);
      if (!account || !good) return null;
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now() + 7 * 24 * 60 * 60 * 1000);
      await store.createSession(digest(token), account._id, expiresAt);
      return { token, expiresAt: expiresAt.toISOString() };
    },
    async verifyToken(token) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const session = await store.findSession(digest(token), new Date(now()));
      return session ? { sub: session.userId } : null;
    },
    async logout(token) { await store.deleteSession(digest(token)); },
  };
}
