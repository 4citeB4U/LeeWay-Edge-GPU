/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.TESTS
TAG: LEEWAY.LCE.HOST_ADAPTER.TEST.V1
WHAT: Validate the 17-operation host adapter and governed qualification handler.
WHY: Prove fail-closed binding, correlation, fencing, leases, replay and recovery paths.
WHO: Creator-authorized LeeWay engineering; synthetic providers are TEST_ONLY.
WHERE: tests/virtual-gpu/lce-host-adapter.test.mjs
WHEN: 2026-12-13.
HOW: node:test with injected synthetic providers; no production authority is implied.
LICENSE: MIT
ASSURANCE: Source-level tests only; synthetic callbacks never qualify production.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

import {SOFTWARE_CAPABILITY, REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';
import {createLceHostAdapter, resolveProviderBindings} from '../../sdk/lce-host-adapter.mjs';
import {createLceQualificationHandler, WORK_ORDER_SCHEMA, HANDLER_ID} from '../../contracts/lce-qualification-handler.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const task = () => ({requestId: 'lce-001', sourceSha256: 'a'.repeat(64), size: 2,
  A: Float32Array.of(1, 2, 3, 4), B: Float32Array.of(5, 6, 7, 8)});
const workOrder = (overrides = {}) => ({
  schema: WORK_ORDER_SCHEMA, workId: 'work-001', requestId: 'lce-001',
  sourceSha256: 'a'.repeat(64), size: 2,
  A: Float32Array.of(1, 2, 3, 4), B: Float32Array.of(5, 6, 7, 8),
  ownerGrantId: 'grant-001', fencingToken: 1, leaseTtlMs: 30000, ...overrides
});

function makeHost(overrides = {}) {
  let saved;
  const calls = [];
  const wrap = (name, fn) => (...args) => { calls.push(name); return fn(...args); };
  const receipt = (name, b) => ({status: 'PASS', requestId: b.requestId,
    inputSha256: b.inputSha256, receiptId: name});
  const host = {
    verifyCanonicalHost: wrap('verifyCanonicalHost', b => ({status: 'PASS',
      requestId: b.requestId, sourceSha256: b.sourceSha256, capability: SOFTWARE_CAPABILITY})),
    runtimeAuthorize: wrap('runtimeAuthorize', b => receipt('runtime-r', b)),
    formulaEvaluate: wrap('formulaEvaluate', b => receipt('formula-r', b)),
    formulaReplayVerify: wrap('formulaReplayVerify', b => receipt('replay-r', b)),
    veritasPre: wrap('veritasPre', b => receipt('pre-r', b)),
    veritasPost: wrap('veritasPost', b => receipt('post-r', b)),
    veritasVerify: wrap('veritasVerify', b => receipt('verified-' + b.phase, b)),
    ldwmdAcquire: wrap('ldwmdAcquire', b => ({status: 'PASS', requestId: b.requestId,
      leaseId: 'lease-r', memoryKind: 'HOST_RAM', allocatedBytes: b.allocationBytes})),
    ldwmdVerify: wrap('ldwmdVerify', b => receipt('lease-verification-r', b)),
    ldwmdRelease: wrap('ldwmdRelease', b => ({status: 'PASS', requestId: b.requestId,
      leaseId: b.lease.leaseId, activeBytes: 0})),
    outputVerify: wrap('outputVerify', b => {
      const a = b.output;
      return a instanceof Float32Array && a.length === 4 &&
        [19, 22, 43, 50].every((v, i) => v === a[i]) &&
        hash(Buffer.from(a.buffer)) === b.resultSha256
        ? {status: 'PASS', requestId: b.requestId, resultSha256: b.resultSha256, receiptId: 'oracle-r'}
        : {status: 'BLOCKED'};
    }),
    continuumStore: wrap('continuumStore', b => {
      saved = Buffer.from(b.output.buffer, b.output.byteOffset, b.output.byteLength);
      saved = Buffer.from(saved);
      return {status: 'PASS', requestId: b.requestId, recordId: 'continuum-r',
        resultSha256: b.resultSha256};
    }),
    continuumReadback: wrap('continuumReadback', () => ({recordId: 'continuum-r', bytes: Buffer.from(saved)})),
    receiptAppend: wrap('receiptAppend', b => receipt('ledger-r', b)),
    receiptReadback: wrap('receiptReadback', b => receipt('chain-r', b)),
    learningAdmit: wrap('learningAdmit', b => ({status: 'PASS', requestId: b.requestId, eventId: 'learning-r'})),
    learningReadback: wrap('learningReadback', b => ({status: 'PASS', requestId: b.requestId,
      eventId: b.learning.eventId, receiptId: b.receipt.receiptId, resultSha256: b.resultSha256}))
  };
  Object.assign(host, overrides);
  return {host, calls};
}

function makeRuntime() {
  const supervisor = {
    register: async d => ({status: 'PASS', handlerId: d.handlerId, registeredAt: '2026-12-13T00:00:00Z'}),
    authorize: async b => ({status: 'PASS', requestId: b.requestId, ownerGrantId: b.ownerGrantId}),
    checkpoint: async b => ({status: 'PASS', requestId: b.requestId,
      resultSha256: b.resultSha256, checkpointId: 'checkpoint-r'})
  };
  const workplane = {
    submit: async b => ({status: 'ACCEPTED', workId: b.workId}),
    readback: async b => ({status: 'PASS', resultSha256: b.checkpoint?.resultSha256, workId: b.workId}),
    cancel: async () => ({status: 'CANCELLED'})
  };
  const resourceGovernor = {
    admit: async b => ({status: 'PASS', workId: b.workId, leaseId: 'governor-lease'}),
    release: async () => ({status: 'PASS'})
  };
  return {supervisor, workplane, resourceGovernor};
}

test('adapter declares all 17 canonical operations and binds the full consumer chain', async () => {
  assert.equal(REQUIRED_HOST_OPERATIONS.length, 17);
  const {host, calls} = makeHost();
  const adapter = createLceHostAdapter({host, instanceId: 'LCE-TEST-001',
    trustRootIds: ['root-test'], providerOrigins: {formulaEvaluate: 'TEST_ONLY'}});
  assert.equal(adapter.operations.length, 17);
  const result = await adapter.execute(task());
  assert.equal(result.status, 'FULL_CHAIN_CONSUMER_CHECKS_PASS');
  assert.equal(result.productionAccepted, false);
  assert.deepEqual([...result.output], [19, 22, 43, 50]);
  assert.equal(calls.length, 18);
  assert.equal(adapter.health().status, 'LCE_ADAPTER_BOUND_FAIL_CLOSED');
  assert.equal(adapter.callLedger().length, 18);
});

test('adapter rejects missing host operations and invalid instance identity', () => {
  const {host} = makeHost();
  delete host.learningAdmit;
  assert.throws(() => createLceHostAdapter({host, instanceId: 'LCE-TEST-001'}),
    /LCE_HOST_BINDING_MISSING_learningAdmit/);
  assert.throws(() => createLceHostAdapter({host: makeHost().host, instanceId: 'pc-primary'}),
    /LCE_INSTANCE_ID_INVALID/);
});

test('adapter rejects correlated-operation reply tampering', async () => {
  const {host} = makeHost({runtimeAuthorize: b => ({status: 'PASS', requestId: 'wrong',
    inputSha256: b.inputSha256, receiptId: 'forged'})});
  const adapter = createLceHostAdapter({host, instanceId: 'LCE-TEST-001'});
  await assert.rejects(adapter.execute(task()), /LCE_OPERATION_CORRELATION_INVALID_runtimeAuthorize/);
});

test('provider resolution reports missing bindings without substituting fixtures', () => {
  const {host} = makeHost();
  const complete = resolveProviderBindings(host);
  assert.equal(complete.complete, true);
  const partial = resolveProviderBindings({formulaEvaluate: host.formulaEvaluate});
  assert.equal(partial.complete, false);
  assert.equal(partial.missing.length, 16);
});

const handlerAdapter = () => {
  const ledger = REQUIRED_HOST_OPERATIONS.flatMap(operation =>
    operation === 'veritasVerify'
      ? [0, 1].map(i => ({operation, requestId: 'lce-001', replySha256: 'a'.repeat(64),
        elapsedNanoseconds: 1 + i, providerOrigin: 'TEST_ONLY'}))
      : [{operation, requestId: 'lce-001', replySha256: 'a'.repeat(64),
        elapsedNanoseconds: 1, providerOrigin: 'TEST_ONLY'}]);
  return {capability: SOFTWARE_CAPABILITY, instanceId: 'LCE-TEST-001',
    operations: REQUIRED_HOST_OPERATIONS,
    execute: async () => ({status: 'FULL_CHAIN_CONSUMER_CHECKS_PASS', productionAccepted: false,
      independentProductionCertificate: false, requestId: 'lce-001',
      inputSha256: 'b'.repeat(64), resultSha256: 'a'.repeat(64),
      continuumRecordId: 'continuum-1', receiptId: 'ra-1', learningEventId: 'learning-1',
      backend: 'LEEWAY_SOFTWARE_HOST_CPU', externalGpuProvider: false}),
    callLedger: () => ledger.map(entry => ({...entry}))};
};

test('qualification handler registers with supervisor and dispatches a governed work order', async () => {
  const adapter = handlerAdapter();
  const handler = createLceQualificationHandler({adapter, ...makeRuntime()});
  assert.equal(handler.descriptor.handlerId, HANDLER_ID);
  const registered = await handler.register();
  assert.equal(registered.handlerId, HANDLER_ID);
  const result = await handler.handle(workOrder());
  assert.equal(result.status, 'GOVERNED_EXECUTION_PASS');
  assert.equal(result.productionAccepted, false);
  assert.equal(handler.state().completedWorkIds.length, 1);
});

test('handler refuses dispatch before registration', async () => {
  const adapter = handlerAdapter();
  const handler = createLceQualificationHandler({adapter, ...makeRuntime()});
  await assert.rejects(handler.handle(workOrder()), /LCE_HANDLER_NOT_REGISTERED/);
});

test('handler rejects replay, stale fencing, invalid fields and unauthorized work', async () => {
  const adapter = handlerAdapter();
  const runtime = makeRuntime();
  const handler = createLceQualificationHandler({adapter, ...runtime});
  await handler.register();
  const first = await handler.handle(workOrder());
  assert.equal(first.status, 'GOVERNED_EXECUTION_PASS');
  const replay = await handler.handle(workOrder());
  assert.equal(replay.status, 'REPLAYED');
  await assert.rejects(handler.handle(workOrder({workId: 'work-002', fencingToken: 1})),
    /LCE_FENCING_TOKEN_STALE/);
  await assert.rejects(handler.handle(workOrder({workId: 'bad id'})), /LCE_WORK_ORDER_ID_INVALID/);
  const denied = createLceQualificationHandler({adapter, ...runtime,
    supervisor: {...runtime.supervisor, authorize: async () => ({status: 'DENIED'})}});
  await denied.register();
  await assert.rejects(denied.handle(workOrder({workId: 'work-003', fencingToken: 2})),
    /LCE_WORK_ORDER_UNAUTHORIZED/);
});

test('handler denies resource admission and cancellation without leaking execution', async () => {
  const {calls} = makeHost();
  const adapter = handlerAdapter();
  const runtime = makeRuntime();
  const denied = createLceQualificationHandler({adapter, ...runtime,
    resourceGovernor: {...runtime.resourceGovernor, admit: async () => ({status: 'DENIED'})}});
  await denied.register();
  await assert.rejects(denied.handle(workOrder()), /LCE_RESOURCE_ADMISSION_DENIED/);
  assert.equal(calls.length, 0);

  const handler = createLceQualificationHandler({adapter, ...runtime});
  await handler.register();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(handler.handle(workOrder({workId: 'work-cancel'}), {signal: controller.signal}),
    /LCE_WORK_ORDER_CANCELLED/);
});
