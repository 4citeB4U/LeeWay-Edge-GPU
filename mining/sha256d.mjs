/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.SHA256D
TAG: LEEWAY.MINING.SHA256D.REFERENCE.V1
WHAT: Provide an exact bounded Bitcoin SHA-256d reference implementation.
WHY: Establish correctness before throughput, pool or provisioning work.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/sha256d.mjs
WHEN: 2026-12-01.
HOW: Two Node SHA-256 passes over an exact 80-byte block header.
LICENSE: MIT
*/

import {createHash} from 'node:crypto';

const asHeader = value => {
  const bytes = Buffer.isBuffer(value) ? Buffer.from(value) :
    value instanceof Uint8Array ? Buffer.from(value) :
    typeof value === 'string' && /^[a-fA-F0-9]{160}$/.test(value)
      ? Buffer.from(value, 'hex')
      : null;
  if (!bytes || bytes.length !== 80) throw new Error('SHA256D_HEADER_80_BYTES_REQUIRED');
  return bytes;
};

export function sha256d(header) {
  const bytes = asHeader(header);
  const first = createHash('sha256').update(bytes).digest();
  return createHash('sha256').update(first).digest();
}

export function bitcoinDisplayHash(header) {
  return Buffer.from(sha256d(header)).reverse().toString('hex');
}

export function headerWithNonce(header, nonce) {
  if (!Number.isSafeInteger(nonce) || nonce < 0 || nonce > 0xffffffff) {
    throw new Error('SHA256D_NONCE_UINT32_REQUIRED');
  }
  const copy = asHeader(header);
  copy.writeUInt32LE(nonce, 76);
  return copy;
}
