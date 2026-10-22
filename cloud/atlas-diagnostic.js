// Classify locally; never output driver messages, which may contain connection details.
export function diagnoseAtlas(error) {
  const pending = [error], seen = new Set(), codes = new Set(), names = new Set(), messages = [];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== 'object' || seen.has(item)) continue;
    seen.add(item);
    if (item.code !== undefined) codes.add(String(item.code));
    if (item.name) names.add(String(item.name));
    if (item.message) messages.push(String(item.message).toLowerCase());
    if (item.cause) pending.push(item.cause);
    if (item.reason?.servers instanceof Map) for (const server of item.reason.servers.values()) pending.push(server.error);
  }
  const has = pattern => messages.some(message => pattern.test(message));
  if (codes.has('13') || has(/not authorized|unauthorized/)) return 'DATABASE_PERMISSIONS';
  if (has(/database name.*(length|long)|database names? (are )?(too )?long|database name is too long/)) return 'DATABASE_NAME';
  if (codes.has('18') || has(/authentication failed|bad auth/)) return 'AUTHENTICATION';
  if (codes.has('ENOTFOUND') || codes.has('ENODATA') || codes.has('ESERVFAIL') || codes.has('EAI_AGAIN') || has(/querysrv|querytxt/)) return 'DNS';
  if ([...names].some(name => /parse|invalidargument/i.test(name)) || has(/invalid scheme|connection string|username and password must be escaped|unescaped/)) return 'URI_FORMAT';
  if (has(/certificate|ssl|tls/)) return 'TLS';
  if (codes.has('ECONNREFUSED') || codes.has('ECONNRESET') || codes.has('ETIMEDOUT') || names.has('MongoServerSelectionError')) return 'NETWORK_OR_ATLAS_ACCESS';
  return 'OTHER';
}
