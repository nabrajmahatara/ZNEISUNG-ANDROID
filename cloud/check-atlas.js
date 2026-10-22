// Read-only connectivity check. URI is supplied by the user's terminal, never printed.
import { MongoClient } from 'mongodb';
import { diagnoseAtlas } from './atlas-diagnostic.js';
import { setServers } from 'node:dns';
import { isIP } from 'node:net';

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set. Enter it privately in your terminal before running this check.');
  process.exitCode = 1;
} else {
  let client;
  try {
    if (process.env.ATLAS_DNS_SERVER) {
      if (!isIP(process.env.ATLAS_DNS_SERVER)) throw new Error('Invalid DNS server');
      setServers([process.env.ATLAS_DNS_SERVER]);
    }
    client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    await client.db('admin').command({ ping: 1 });
    console.log('MongoDB connection and ping succeeded. No library or account data was changed.');
  } catch (error) {
    console.error(`MongoDB connection failed. Diagnostic category: ${diagnoseAtlas(error)}`);
    process.exitCode = 1;
  } finally { if (client) await client.close(); }
}
