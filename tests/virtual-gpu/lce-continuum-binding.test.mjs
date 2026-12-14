/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.TESTS
TAG: LEEWAY.LCE.CONTINUUM_BINDING.TEST.V2_EVIDENCE_INTEGRITY
WHAT: Validate complete canonical evidence preservation through Continuum store and readback.
WHY: Replacer-array stringify silently discarded nested evidence before hashing and custody.
WHO: Creator-authorized LeeWay engineering; synthetic provider is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-continuum-binding.test.mjs
WHEN: 2026-12-13; 2026-12-13 evidence-integrity repair.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic provider never qualifies production storage.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

import {createLceContinuumBinding} from '../../contracts/lce-continuum-binding.mjs';
import {canonicalEvidence, canonicalEvidenceBytes} from '../../contracts/leeway-canonical-evidence.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const request = evidence => ({requestId: 'req-evidence', tenant: 'tenant-a',
  workId: 'work-evidence', resultSha256: sha(canonicalEvidenceBytes(evidence)), evidence});

function makeProvider(overrides = {}) {
  const records = new Map();
  const provider = {
    ingestInteraction: async (input, ctx) => {
      if (ctx.tenant !== input.tenant) throw Object.assign(new Error('CONTINUUM_CONTEXT_MISMATCH'),
        {code: 'CONTINUUM_CONTEXT_MISMATCH'});
      if (sha(input.bytes) !== input.contentSha256) throw Object.assign(new Error('CONTENT_PIN'),
        {code: 'CONTENT_PIN'});
      const recordId = 'record-' + records.size;
      records.set(recordId, {record: {...input, recordId, receiptId: 'receipt-' + recordId},
        bytes: Buffer.from(input.bytes)});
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

const makeBinding = provider => createLceContinuumBinding({provider,
  context: {tenant: 'tenant-a'}, viewId: 'lce'});

test('original replacer-array serialization loses nested evidence (documented failure)', () => {
  const evidence = {outer: {nested: 'kept'}, top: 'x'};
  const broken = JSON.stringify(evidence, Object.keys(evidence).sort());
  assert.equal(broken, '{"outer":{},"top":"x"}');
  assert.notEqual(broken, canonicalEvidence(evidence));
  assert.equal(canonicalEvidence(evidence), '{"outer":{"nested":"kept"},"top":"x"}');
});

test('canonicalization preserves nested objects, arrays, empty structures and primitives', () => {
  const evidence = {
    zEmptyObject: {}, aEmptyArray: [], nested: {level2: {level3: 'deep'}},
    arrayOfObjects: [{b: 2, a: 1}, {d: [null, true, false, -1.5, 'text']}],
    nullValue: null, bool: true, num: 0, str: 'quote"and\\slash'
  };
  const bytes = canonicalEvidenceBytes(evidence);
  assert.equal(bytes.toString('utf8'),
    '{"aEmptyArray":[],"arrayOfObjects":[{"a":1,"b":2},{"d":[null,true,false,-1.5,"text"]}],' +
    '"bool":true,"nested":{"level2":{"level3":"deep"}},"nullValue":null,"num":0,' +
    '"str":"quote\\"and\\\\slash","zEmptyObject":{}}');
  assert.equal(JSON.parse(bytes.toString('utf8')).nested.level2.level3, 'deep');
});

test('insertion order is irrelevant; distinct nested evidence gives distinct hashes', () => {
  assert.equal(canonicalEvidence({b: 1, a: {d: 2, c: 3}}),
    canonicalEvidence({a: {c: 3, d: 2}, b: 1}));
  const a = sha(canonicalEvidenceBytes({outer: {nested: 'kept'}, top: 'x'}));
  const b = sha(canonicalEvidenceBytes({outer: {nested: ' altered'}, top: 'x'}));
  assert.notEqual(a, b);
});

test('unsupported or ambiguous evidence values are rejected', () => {
  assert.throws(() => canonicalEvidenceBytes({bad: undefined}), /LCE_EVIDENCE_VALUE_UNSUPPORTED/);
  assert.throws(() => canonicalEvidenceBytes({bad: Infinity}), /LCE_EVIDENCE_NUMBER_INVALID/);
  assert.throws(() => canonicalEvidenceBytes({bad: () => 1}), /LCE_EVIDENCE_VALUE_UNSUPPORTED/);
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => canonicalEvidenceBytes(cycle), /LCE_EVIDENCE_CYCLE_INVALID/);
});

test('sparse arrays and extra array properties fail closed (original defect)', () => {
  const sparse = [, 1];
  assert.throws(() => canonicalEvidenceBytes(sparse), /LCE_EVIDENCE_SPARSE_ARRAY_INVALID/);
  const extra = [1, 2]; extra.note = 'x';
  assert.throws(() => canonicalEvidenceBytes(extra), /LCE_EVIDENCE_ARRAY_PROPERTY_INVALID/);
  // The original map().join() serializer produced unparseable "[,1]".
  assert.equal(JSON.stringify(sparse.map(v => v)), '[null,1]');
  assert.throws(() => JSON.parse('[,1]'), SyntaxError);
});

test('inherited indices, out-of-range, symbol and hidden array properties fail closed', () => {
  class InheritedArray extends Array {}
  InheritedArray.prototype[0] = 9;
  const inherited = new InheritedArray(2);
  inherited[1] = 'x';
  assert.throws(() => canonicalEvidenceBytes(inherited), /LCE_EVIDENCE_(SPARSE_ARRAY|PROTOTYPE)_INVALID/);

  const outOfRange = [1]; outOfRange['4294967295'] = 'hidden';
  assert.throws(() => canonicalEvidenceBytes(outOfRange), /LCE_EVIDENCE_ARRAY_PROPERTY_INVALID/);

  const symbolKeyed = [1]; symbolKeyed[Symbol('evidence')] = 2;
  assert.throws(() => canonicalEvidenceBytes(symbolKeyed), /LCE_EVIDENCE_ARRAY_PROPERTY_INVALID/);

  const hidden = [1]; Object.defineProperty(hidden, 'note', {value: 'x', enumerable: false});
  assert.throws(() => canonicalEvidenceBytes(hidden), /LCE_EVIDENCE_ARRAY_PROPERTY_INVALID/);
});

test('overridden iteration and accessor array elements fail closed', () => {
  class OverriddenArray extends Array { map() { return [undefined]; } }
  const overridden = new OverriddenArray(1); overridden[0] = 1;
  assert.throws(() => canonicalEvidenceBytes(overridden), /LCE_EVIDENCE_PROTOTYPE_INVALID/);

  let reads = 0;
  const accessor = [1, 2];
  Object.defineProperty(accessor, 0, {get: () => { reads += 1; return reads; }, enumerable: true});
  assert.throws(() => canonicalEvidenceBytes(accessor), /LCE_EVIDENCE_ACCESSOR_INVALID/);
  assert.equal(reads, 0);
});

test('global Array method overrides cannot change canonical bytes', () => {
  const originalMap = Array.prototype.map;
  const originalJoin = Array.prototype.join;
  const originalSort = Array.prototype.sort;
  const expected = canonicalEvidenceBytes({b: [1, 2], a: {z: 3, y: 4}}).toString('utf8');
  try {
    Array.prototype.map = () => ['BROKEN'];
    Array.prototype.join = () => 'BROKEN';
    Array.prototype.sort = () => ['BROKEN'];
    assert.equal(canonicalEvidenceBytes({b: [1, 2], a: {z: 3, y: 4}}).toString('utf8'), expected);
  } finally {
    Array.prototype.map = originalMap;
    Array.prototype.join = originalJoin;
    Array.prototype.sort = originalSort;
  }
});

test('hidden, symbol and accessor object properties fail closed', () => {
  const hidden = {a: 1}; Object.defineProperty(hidden, 'b', {value: 2, enumerable: false});
  assert.throws(() => canonicalEvidenceBytes(hidden), /LCE_EVIDENCE_OBJECT_PROPERTY_INVALID/);
  const symbol = {a: 1}; symbol[Symbol('x')] = 2;
  assert.throws(() => canonicalEvidenceBytes(symbol), /LCE_EVIDENCE_OBJECT_PROPERTY_INVALID/);
  const accessor = {a: 1}; Object.defineProperty(accessor, 'b', {get: () => 2, enumerable: true});
  assert.throws(() => canonicalEvidenceBytes(accessor), /LCE_EVIDENCE_OBJECT_PROPERTY_INVALID/);
});

test('excessive nesting fails closed', () => {
  let deep = 1;
  for (let i = 0; i < 70; i += 1) deep = [deep];
  assert.throws(() => canonicalEvidenceBytes(deep), /LCE_EVIDENCE_DEPTH_INVALID/);
});

test('null placement and distinct nested evidence remain distinguishable', () => {
  const a = canonicalEvidenceBytes({list: [null, 1]});
  const b = canonicalEvidenceBytes({list: [1, null]});
  assert.notEqual(a.toString('utf8'), b.toString('utf8'));
  assert.deepEqual(JSON.parse(canonicalEvidenceBytes({outer: {nested: [null, {a: []}]}})),
    {outer: {nested: [null, {a: []}]}});
});

test('store and readback preserve exact canonical bytes and correlated receipt', async () => {
  const evidence = {outer: {nested: 'kept', list: [{a: 1}, [null, 2]]}, top: 'x'};
  const binding = makeBinding(makeProvider());
  const stored = await binding.store(request(evidence));
  assert.equal(stored.contentSha256, sha(canonicalEvidenceBytes(evidence)));
  const read = await binding.readback({recordId: stored.recordId, tenant: 'tenant-a',
    expectedSha256: stored.contentSha256});
  assert.equal(read.status, 'PASS');
  assert.equal(sha(read.bytes), stored.contentSha256);
  assert.equal(JSON.parse(read.bytes.toString('utf8')).outer.nested, 'kept');
  assert.equal(read.receiptId, stored.receiptId);
  assert.equal(read.productionAccepted, false);
});

test('restart recovery preserves complete evidence hash', async () => {
  const provider = makeProvider();
  const evidence = {outer: {nested: 'after-restart'}, values: [1, null, false]};
  const stored = await makeBinding(provider).store(request(evidence));
  const recovered = await makeBinding(provider).readback({recordId: stored.recordId,
    tenant: 'tenant-a', expectedSha256: stored.contentSha256});
  assert.equal(recovered.status, 'PASS');
  assert.equal(sha(recovered.bytes), sha(canonicalEvidenceBytes(evidence)));
});

test('cross-tenant access denial and mismatched content pin remain enforced', async () => {
  const binding = makeBinding(makeProvider());
  const evidence = {outer: {nested: 'tenant-scoped'}, top: 'x'};
  const stored = await binding.store(request(evidence));
  await assert.rejects(binding.readback({recordId: stored.recordId, tenant: 'tenant-b',
    expectedSha256: stored.contentSha256}), /LCE_CONTINUUM_TENANT_MISMATCH/);
  await assert.rejects(binding.readback({recordId: stored.recordId, tenant: 'tenant-a',
    expectedSha256: sha(canonicalEvidenceBytes({outer: {nested: 'different'}}))}),
    /LCE_CONTINUUM_READBACK_HASH_MISMATCH/);
});

test('binding still fails closed on missing provider, invalid view and absent owner context', () => {
  assert.throws(() => createLceContinuumBinding({provider: {}, context: {}, viewId: 'lce'}),
    /LCE_CONTINUUM_PROVIDER_MISSING_ingestInteraction/);
  assert.throws(() => createLceContinuumBinding({provider: makeProvider(), context: {}, viewId: 'all'}),
    /LCE_CONTINUUM_VIEW_REQUIRED/);
  assert.throws(() => createLceContinuumBinding({provider: makeProvider(), context: null, viewId: 'lce'}),
    /LCE_CONTINUUM_OWNER_CONTEXT_REQUIRED/);
});
