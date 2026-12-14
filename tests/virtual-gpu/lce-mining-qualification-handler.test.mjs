/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.TESTS
TAG: LEEWAY.LCE.SHA256D_QUALIFICATION_HANDLER.TEST.V1
WHAT: Validate SHA-256d governed qualification dispatch and exact nonce/evaluation accounting.
WHY: Prove mining compatibility without matrix substitution or fixture production claims.
WHO: Creator-authorized LeeWay engineering; synthetic providers are TEST_ONLY.
WHERE: tests/virtual-gpu/lce-mining-qualification-handler.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic callbacks never qualify production.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

import {REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';
import {sha256d, headerWithNonce} from '../../mining/sha256d.mjs';
import {createLceMiningQualificationHandler, MINING_WORK_ORDER_SCHEMA,
  MINING_HANDLER_ID} from '../../contracts/lce-mining-qualification-handler.mjs';

const GENESIS =
  '01000000' + '00'.repeat(32) +
  '3ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa4b1e5e4a' +
  '29ab5f49ffff001d1dac2b7c';
const sha = value => createHash('sha256').update(value).digest('hex');
const order = (overrides = {}) => ({
  schema: MINING_WORK_ORDER_SCHEMA, workId: 'mining-work-001', requestId: 'mining-req-001',
  workerId: 'LEEWAY-MINER-001', headerHex: GENESIS, startNonce: 100, iterations: 64,
  ownerGrantId: 'grant-mining-001', fencingToken: 1, leaseTtlMs: 30000,
  sourceSha256: sha(GENESIS), ...overrides
});

function makeHost(overrides = {}) {
  const calls = [];
  const wrap = (name, fn) => (...args) => { calls.push(name); return fn(...args); };
  const pass = (name, b) => ({status: 'PASS', requestId: b.requestId, receiptId: name});
  const host = {};
  for (const key of REQUIRED_HOST_OPERATIONS) host[key] = wrap(key, b => pass(key, b));
  host.verifyCanonicalHost = wrap('verifyCanonicalHost', b => ({status: 'PASS',
    requestId: b.requestId, sourceSha256: b.sourceSha256, capability: b.capability,
    receiptId: 'source-pin'}));
  host.ldwmdRelease = wrap('ldwmdRelease', b => ({status: 'PASS', requestId: b.requestId,
    leaseId: b.lease?.leaseId, activeBytes: 0, receiptId: 'ldwmdRelease'}));
  host.outputVerify = wrap('outputVerify', b => ({status: 'PASS', requestId: b.requestId,
    resultSha256: b.resultSha256, receiptId: 'output-oracle'}));
  host.continuumStore = wrap('continuumStore', b => ({status: 'PASS',
    requestId: b.requestId, recordId: 'continuum-1', resultSha256: b.resultSha256}));
  host.continuumReadback = wrap('continuumReadback', b => ({status: 'PASS',
    requestId: b.requestId, resultSha256: b.stored.resultSha256, recordId: b.stored.recordId}));
  Object.assign(host, overrides);
  return {host, calls};
}

function makeRuntime() {
  return {
    supervisor: {
      register: async d => ({status: 'PASS', handlerId: d.handlerId}),
      authorize: async b => ({status: 'PASS', requestId: b.requestId, ownerGrantId: b.ownerGrantId}),
      checkpoint: async b => ({status: 'PASS', requestId: b.requestId,
        resultSha256: b.resultSha256, checkpointId: 'cp-1'})
    },
    workplane: {
      submit: async b => ({status: 'ACCEPTED', workId: b.workId}),
      readback: async b => ({status: 'PASS', resultSha256: b.checkpoint?.resultSha256}),
      cancel: async () => ({status: 'CANCELLED'})
    },
    resourceGovernor: {
      admit: async b => ({status: 'PASS', workId: b.workId, leaseId: 'lease-1'}),
      release: async () => ({status: 'PASS'})
    }
  };
}

test('SHA-256d handler uses the canonical mining batch contract and exact evaluation counts', async () => {
  const {host, calls} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...makeRuntime()});
  assert.equal(handler.descriptor.workload, 'SHA-256d');
  assert.equal(handler.descriptor.headerBytes, 80);
  await handler.register();
  const result = await handler.handle(order());
  assert.equal(result.status, 'GOVERNED_SHA256D_QUALIFICATION_PASS');
  assert.equal(result.workload, 'SHA-256d');
  assert.equal(result.hashes, 64);
  assert.equal(result.iterations, 64);
  assert.equal(result.finalNonce, 163);
  assert.equal(result.lastDigestHex,
    sha256d(headerWithNonce(GENESIS, 163)).toString('hex'));
  assert.ok(result.hashesPerSecond > 0);
  assert.equal(result.productionAccepted, false);
  assert.equal(new Set(calls).size, REQUIRED_HOST_OPERATIONS.length);
  assert.deepEqual([...new Set(calls)].sort(), [...REQUIRED_HOST_OPERATIONS].sort());
  assert.equal(calls.length, REQUIRED_HOST_OPERATIONS.length + 1);
});

test('work order rejects matrix fields, bad headers, nonce overflow and invalid fields', async () => {
  const {host} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...makeRuntime()});
  await handler.register();
  await assert.rejects(handler.handle({...order(), A: [1], B: [2], size: 2}),
    /LCE_MINING_ORDER_FIELDS_INVALID/);
  await assert.rejects(handler.handle(order({headerHex: 'abcd'})),
    /LCE_MINING_HEADER_80_BYTES_REQUIRED/);
  await assert.rejects(handler.handle(order({startNonce: 0xffffffff, iterations: 2})),
    /LCE_MINING_NONCE_ALLOCATION_OVERFLOW/);
  await assert.rejects(handler.handle(order({fencingToken: 0})), /LCE_MINING_FENCING_INVALID/);
});

test('handler enforces registration, replay, fencing, owner grant, resource denial and cancellation', async () => {
  const {host} = makeHost();
  const runtime = makeRuntime();
  const unregistered = createLceMiningQualificationHandler({host, ...runtime});
  await assert.rejects(unregistered.handle(order()), /LCE_MINING_HANDLER_NOT_REGISTERED/);

  const handler = createLceMiningQualificationHandler({host, ...runtime});
  await handler.register();
  const first = await handler.handle(order());
  assert.equal(first.status, 'GOVERNED_SHA256D_QUALIFICATION_PASS');
  assert.equal((await handler.handle(order())).status, 'REPLAYED');
  await assert.rejects(handler.handle(order({workId: 'mining-work-002', fencingToken: 1})),
    /LCE_MINING_FENCING_TOKEN_STALE/);

  const denied = createLceMiningQualificationHandler({host, ...runtime,
    supervisor: {...runtime.supervisor, authorize: async () => ({status: 'DENIED'})}});
  await denied.register();
  await assert.rejects(denied.handle(order({workId: 'mining-work-003', fencingToken: 2})),
    /LCE_MINING_WORK_ORDER_UNAUTHORIZED/);

  const noResource = createLceMiningQualificationHandler({host, ...runtime,
    resourceGovernor: {...runtime.resourceGovernor, admit: async () => ({status: 'DENIED'})}});
  await noResource.register();
  await assert.rejects(noResource.handle(order({workId: 'mining-work-004', fencingToken: 2})),
    /LCE_MINING_RESOURCE_ADMISSION_DENIED/);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(handler.handle(order({workId: 'mining-work-005', fencingToken: 2}),
    {signal: controller.signal}), /LCE_MINING_CANCELLED/);
});

test('missing authoritative provider binding fails closed', () => {
  const {host} = makeHost();
  delete host.learningReadback;
  assert.throws(() => createLceMiningQualificationHandler({host, ...makeRuntime()}),
    /LCE_MINING_HOST_BINDING_MISSING_learningReadback/);
});

test('concurrent identical work orders execute the computation at most once', async () => {
  const {host, calls} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...makeRuntime()});
  await handler.register();
  const wo = order({workId: 'mining-concurrent'});
  const [first, second] = await Promise.allSettled([handler.handle(wo), handler.handle(wo)]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.status, 'rejected');
  assert.equal(second.reason.code, 'LCE_MINING_WORK_IN_FLIGHT');
  assert.equal(calls.filter(name => name === 'ldwmdAcquire').length, 1);
  assert.equal(calls.filter(name => name === 'outputVerify').length, 1);
  assert.equal(handler.state().inFlightWorkIds.length, 0);
});

test('lower fence arriving during in-flight execution is rejected', async () => {
  const {host} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...makeRuntime()});
  await handler.register();
  const high = handler.handle(order({workId: 'fence-high', fencingToken: 9}));
  await assert.rejects(handler.handle(order({workId: 'fence-low', fencingToken: 3})),
    /LCE_MINING_FENCING_TOKEN_STALE/);
  const result = await high;
  assert.equal(result.status, 'GOVERNED_SHA256D_QUALIFICATION_PASS');
  assert.equal(handler.state().highestFence, 9);
});

test('ldwmd verification failure releases the acquired lease and the governor reservation', async () => {
  let releases = 0;
  const runtime = makeRuntime();
  runtime.resourceGovernor = {...runtime.resourceGovernor,
    release: async () => { releases += 1; return {status: 'PASS'}; }};
  const {host, calls} = makeHost({ldwmdVerify: () => ({status: 'DENIED'})});
  const handler = createLceMiningQualificationHandler({host, ...runtime});
  await handler.register();
  await assert.rejects(handler.handle(order({workId: 'leak-verify'})),
    /LCE_MINING_LDWMD_VERIFY_UNVERIFIED/);
  assert.equal(calls.filter(name => name === 'ldwmdRelease').length, 1);
  assert.equal(releases, 1);
});

test('cancellation after admission prevents dispatch and preserves cleanup', async () => {
  const controller = new AbortController();
  const runtime = makeRuntime();
  const gov = runtime.resourceGovernor;
  let releases = 0;
  runtime.resourceGovernor = {...gov, admit: async b => {
    const reply = await gov.admit(b);
    controller.abort();
    return reply;
  }, release: async () => { releases += 1; return {status: 'PASS'}; }};
  const {host, calls} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...runtime});
  await handler.register();
  await assert.rejects(handler.handle(order({workId: 'cancel-after-admit'}),
    {signal: controller.signal}), /LCE_MINING_CANCELLED_AFTER_ADMISSION/);
  assert.equal(calls.filter(name => name === 'ldwmdAcquire').length, 0);
  assert.equal(calls.filter(name => name === 'outputVerify').length, 0);
  assert.equal(releases, 1);
});

test('deadline propagation terminates execution and releases resources', async () => {
  const {host, calls} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...makeRuntime()});
  await handler.register();
  await assert.rejects(handler.handle(order({workId: 'deadline-1', iterations: 100000}),
    {timeoutMs: 1}), /LCE_MINING_DEADLINE_EXCEEDED/);
  assert.equal(calls.filter(name => name === 'ldwmdRelease').length, 1);
});

test('an unverified release response is an unresolved resource custody failure', async () => {
  const runtime = makeRuntime();
  runtime.resourceGovernor = {...runtime.resourceGovernor,
    release: async () => ({status: 'FAILED'})};
  const {host} = makeHost();
  const handler = createLceMiningQualificationHandler({host, ...runtime});
  await handler.register();
  await assert.rejects(handler.handle(order({workId: 'release-fail'})),
    error => error.code === 'LCE_MINING_RESOURCE_RELEASE_UNVERIFIED' &&
      error.custody === 'UNRESOLVED_RESOURCE_CUSTODY');
});
