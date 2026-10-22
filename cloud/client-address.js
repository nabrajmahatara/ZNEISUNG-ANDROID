import { isIP } from 'node:net';

// Render public web service mode relies on Render's Cloudflare edge replacing
// CF-Connecting-IP. Never enable this when the process can be reached directly
// or via a private network that can supply arbitrary headers.
export function clientAddress(req, renderPublic = false) {
  if (!renderPublic) return req.socket.remoteAddress || null;
  const address = req.headers['cf-connecting-ip'];
  return typeof address === 'string' && isIP(address.trim()) ? address.trim() : null;
}
