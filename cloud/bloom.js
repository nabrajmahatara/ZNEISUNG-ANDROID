import { createHash } from 'node:crypto';

// An advisory in-memory cache only. Other processes may have newer data.
export class BloomFilter {
  constructor(bits = 1 << 20, hashes = 7) {
    if (!Number.isInteger(bits) || bits < 8 || !Number.isInteger(hashes) || hashes < 1 || hashes > 8) throw new Error('Invalid filter size');
    this.bits = bits;
    this.hashes = hashes;
    this.data = new Uint8Array(Math.ceil(bits / 8));
  }
  positions(value) {
    const digest = createHash('sha256').update(value).digest();
    return Array.from({ length: this.hashes }, (_, i) => digest.readUInt32BE(i * 4) % this.bits);
  }
  add(value) { for (const p of this.positions(value)) this.data[p >> 3] |= 1 << (p & 7); }
  mightContain(value) { return this.positions(value).every(p => (this.data[p >> 3] & (1 << (p & 7))) !== 0); }
}
