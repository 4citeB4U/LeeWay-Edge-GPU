import test from 'node:test';
import assert from 'node:assert/strict';
import {bitcoinDisplayHash, headerWithNonce, sha256d} from '../../mining/sha256d.mjs';

const genesisHeader =
  '01000000' + '00'.repeat(32) +
  '3ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa4b1e5e4a' +
  '29ab5f49ffff001d1dac2b7c';

test('Bitcoin genesis header produces the canonical block hash', () => {
  assert.equal(
    bitcoinDisplayHash(genesisHeader),
    '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f'
  );
  assert.equal(sha256d(genesisHeader).length, 32);
});

test('nonce mutation is bounded and does not mutate the source header', () => {
  const source = Buffer.from(genesisHeader, 'hex');
  const changed = headerWithNonce(source, 0);
  assert.equal(source.readUInt32LE(76), 2083236893);
  assert.equal(changed.readUInt32LE(76), 0);
  assert.throws(() => headerWithNonce(source, -1), /SHA256D_NONCE_UINT32_REQUIRED/);
});

test('only an exact 80-byte header is accepted', () => {
  assert.throws(() => sha256d(Buffer.alloc(79)), /SHA256D_HEADER_80_BYTES_REQUIRED/);
});
