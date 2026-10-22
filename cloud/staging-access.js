import { timingSafeEqual } from 'node:crypto';

// This is a temporary staging gate, not end-user authentication.
export function stagingAccess(expected) {
  if (typeof expected !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(expected)) throw new Error('A strong staging access key is required');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return req => {
    const actual = req.headers['x-zneisung-staging-key'];
    if (typeof actual !== 'string') return false;
    const bytes = Buffer.from(actual, 'utf8');
    return bytes.length === expectedBytes.length && timingSafeEqual(bytes, expectedBytes);
  };
}
