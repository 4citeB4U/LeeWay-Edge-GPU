/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.TESTS
TAG: LEEWAY.LCE.CONTINUUM_BINDING.TEST.V1
WHAT: Validate LCE Continuum store/readback binding against a canonical provider shape.
WHY: Commission operations 12-13 consumer-side without replacing the storage authority.
WHO: Creator-authorized LeeWay engineering; synthetic provider is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-continuum-binding.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic provider never qualifies production storage.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

import {createLceContinuumBinding} from '../../contracts/lce-continuum-binding.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = () => ({lastDigestHex: 'ab'.repeat(32), hashes: 64, elapsedNanoseconds: 1234});
const resultSha = () => sha(Buffer.from(JSON.stringify(evidence(), Object.keys(evidence()).sort())));

function makeProvider(overrides = {}) {
  const records = new Map();
  const provider = {
    ingestInteraction: async (input, ctx) => {
      if (ctx.tenant !== input.tenant) throw new Error('CONTINUUM_CONTEXT_MISMATCH');
      const recordId = 'record-' + records.size;
      records.set(recordId, {record: {...input, recordId, receiptId: 'receipt-' + recordId},
        bytes: input.bytes});
      return {recordId, receiptId: 'receipt-' + recordId, idempotentReplay: false};
    },
    getContent: async id => records.get(id) ?? null,
    getReceipt: async id => {
      for (const value of records.values()) if (value.record.receiptId === id) {
        return {receiptId: id, recordId: value.record.recordId};
      }
      return null;
    },
    inspect: async id => records.get(id)?.record ?? null,
    counts: async () => ({records: records.size})
  };
  Object.assign(provider, overrides);
  return provider;
}

test('continuumStore and continuumReadback preserve exact content hashes and receipts', async () => {
  const binding = createLceContinuumBinding({provider: makeProvider(),
    context: {tenant: 'tenant-a'}, viewId: 'lce'});
  assert.deepEqual([...binding.operations], ['continuumStore', 'continuumReadback']);
  const stored = await binding.store({requestId: 'req-1', tenant: 'tenant-a', workId: 'work-1',
    resultSha256: resultSha(), evidence: evidence()});
  assert.equal(stored.contentSha256, resultSha());
  assert.equal(stored.tenant, 'tenant-a');
  const read = await binding.readback({recordId: stored.recordId, tenant: 'tenant-a',
    expectedSha256: stored.contentSha256});
  assert.equal(read.status, 'PASS');
  assert.equal(read.receiptId, stored.receiptId);
  assert.equal(read.productionAccepted, false);
});

test('binding fails closed on missing provider, invalid view and absent owner context', () => {
  assert.throws(() => createLceContinuumBinding({provider: {}, context: {}, viewId: 'lce'}),
    /LCE_CONTINUUM_PROVIDER_MISSING_ingestInteraction/);
  assert.throws(() => createLceContinuumBinding({provider: makeProvider(), context: {}, viewId: 'all'}),
    /LCE_CONTINUUM_VIEW_REQUIRED/);
  assert.throws(() => createLceContinuumBinding({provider: makeProvider(), context: null, viewId: 'lce'}),
    /LCE_CONTINUUM_OWNER_CONTEXT_REQUIRED/);
});

test('content pin, tenant boundary and receipt correlation are enforced', async () => {
  const binding = createLceContinuumBinding({provider: makeProvider(),
    context: {tenant: 'tenant-a'}, viewId: 'lce'});
  await assert.rejects(binding.store({requestId: 'req-2', tenant: 'tenant-a', workId: 'work-2',
    resultSha256: 'a'.repeat(64), evidence: evidence()}), /LCE_CONTINUUM_CONTENT_PIN_MISMATCH/);
  const stored = await binding.store({requestId: 'req-3', tenant: 'tenant-a', workId: 'work-3',
    resultSha256: resultSha(), evidence: evidence()});
  await assert.rejects(binding.readback({recordId: stored.recordId, tenant: 'tenant-b',
    expectedSha256: stored.contentSha256}), /LCE_CONTINUUM_TENANT_MISMATCH/);
  await assert.rejects(binding.readback({recordId: stored.recordId, tenant: 'tenant-a',
    expectedSha256: 'b'.repeat(64)}), /LCE_CONTINUUM_READBACK_HASH_MISMATCH/);
});
