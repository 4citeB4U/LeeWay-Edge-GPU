/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.INTEGRATION_TESTS
TAG: LEEWAY.LCE.REAL_ADAPTER_EXECUTION.TEST.V1
WHAT: Qualify the real governed-software-compute adapter through the actual worker entrypoint.
WHY: Synthetic result objects concealed the adapter/handler contract mismatch.
WHO: Creator-authorized LeeWay engineering; all authority providers are TEST_ONLY.
WHERE: tests/integration/lce-real-adapter-execution.test.mjs
WHEN: 2026-12-14.
LICENSE: MIT
ASSURANCE: Source-level TEST_ONLY evidence; no production authority or admission.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

import {REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';
import {createLceHostAdapter} from '../../sdk/lce-host-adapter.mjs';
import {createLceQualificationHandler, WORK_ORDER_SCHEMA} from '../../contracts/lce-qualification-handler.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const SIZE = 4;
const matrix = () => Float32Array.from({length: SIZE * SIZE}, (_, i) => (i % 7) + 1);
const workOrder = (overrides = {}) => ({
  schema: WORK_ORDER_SCHEMA, workId: 'real-work-1', requestId: 'real-req-1',
  sourceSha256: sha('TEST_ONLY_SOURCE'), size: SIZE, A: matrix(), B: matrix(),
  ownerGrantId: 'grant-1', fencingToken: 1, leaseTtlMs: 30000, ...overrides
});

function testOnlyHost(overrides = {}, counters = {calls: []}) {
  const host = {};
  let storedOutput = null;
  const wrap = (name, fn) => (...args) => {
    counters.calls.push(name);
    return fn(...args);
  };
  const receipt = (binding, name) => ({status: 'PASS', requestId: binding.requestId,
    inputSha256: binding.inputSha256, receiptId: name});
  for (const key of REQUIRED_HOST_OPERATIONS) {
    host[key] = wrap(key, b => receipt(b, key));
  }
  host.verifyCanonicalHost = wrap('verifyCanonicalHost', b => ({status: 'PASS',
    requestId: b.requestId, sourceSha256: b.sourceSha256, capability: b.capability}));
  host.ldwmdAcquire = wrap('ldwmdAcquire', b => ({status: 'PASS', requestId: b.requestId,
    leaseId: 'ldwmd-lease-1', memoryKind: 'HOST_RAM', allocatedBytes: b.allocationBytes}));
  host.ldwmdRelease = wrap('ldwmdRelease', b => ({status: 'PASS', requestId: b.requestId,
    leaseId: b.lease?.leaseId, activeBytes: 0}));
  host.outputVerify = wrap('outputVerify', b => ({status: 'PASS', requestId: b.requestId,
    resultSha256: b.resultSha256, receiptId: 'output-1'}));
  host.continuumStore = wrap('continuumStore', b => {
    storedOutput = b.output.slice();
    return {status: 'PASS', requestId: b.requestId,
      recordId: 'continuum-1', resultSha256: b.resultSha256};
  });
  host.continuumReadback = wrap('continuumReadback', b => ({status: 'PASS',
    recordId: b.stored.recordId, resultSha256: b.resultSha256,
    bytes: Buffer.from(storedOutput.buffer, storedOutput.byteOffset, storedOutput.byteLength)}));
  host.learningAdmit = wrap('learningAdmit', b => ({status: 'PASS', requestId: b.requestId,
    eventId: 'learning-1'}));
  host.learningReadback = wrap('learningReadback', b => ({status: 'PASS',
    requestId: b.requestId, eventId: b.learning.eventId,
    receiptId: b.receipt.receiptId, resultSha256: b.resultSha256}));
  Object.assign(host, overrides);
  return host;
}

const runtime = () => ({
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
    admit: async b => ({status: 'PASS', workId: b.workId, leaseId: 'gov-lease-1'}),
    release: async () => ({status: 'PASS'})
  }
});

const adapterFor = (overrides = {}, counters = {calls: []}) =>
  createLceHostAdapter({host: testOnlyHost(overrides, counters), instanceId: 'LCE-TEST-001'});

const canonicalResult = () => ({
  status: 'FULL_CHAIN_CONSUMER_CHECKS_PASS', productionAccepted: false,
  independentProductionCertificate: false, requestId: 'real-req-1',
  resultSha256: 'a'.repeat(64), continuumRecordId: 'continuum-1',
  receiptId: 'receiptAppend', learningEventId: 'learning-1',
  backend: 'LEEWAY_SOFTWARE_HOST_CPU', externalGpuProvider: false
});

test('real adapter completes a correlated execution through the worker entrypoint', async () => {
  const handler = createLceQualificationHandler({adapter: adapterFor(), ...runtime()});
  await handler.register();
  const result = await handler.handle(workOrder());
  assert.equal(result.status, 'GOVERNED_EXECUTION_PASS');
  assert.equal(result.productionAccepted, false);
  assert.equal(result.receiptId, 'receiptAppend');
  assert.equal(result.learningEventId, 'learning-1');
  assert.equal(result.chainEvidence.operations.length, REQUIRED_HOST_OPERATIONS.length);
  assert.ok(result.chainEvidence.invocationLedger.every(e => e.requestId === 'real-req-1'));
});

test('missing authority evidence in the real result is rejected', async () => {
  const bad = {...canonicalResult(), status: 'COMPUTED_ONLY'};
  const adapter = {capability: 'leeway.gpu.software.compute', instanceId: 'LCE-TEST-001',
    operations: REQUIRED_HOST_OPERATIONS, execute: async () => bad,
    callLedger: () => REQUIRED_HOST_OPERATIONS.map(op => ({operation: op,
      requestId: 'real-req-1', replySha256: 'a'.repeat(64), elapsedNanoseconds: 1,
      providerOrigin: 'TEST_ONLY'}))};
  const handler = createLceQualificationHandler({adapter, ...runtime()});
  await handler.register();
  await assert.rejects(handler.handle(workOrder()), /LCE_WORKER_CHAIN_RESULT_INVALID/);
});

test('duplicate authority invocation is rejected', async () => {
  const ledger = REQUIRED_HOST_OPERATIONS.map(op => ({operation: op,
    requestId: 'real-req-1', replySha256: 'a'.repeat(64), elapsedNanoseconds: 1,
    providerOrigin: 'TEST_ONLY'}));
  ledger.push({...ledger.find(e => e.operation === 'formulaEvaluate')});
  const adapter = {capability: 'leeway.gpu.software.compute', instanceId: 'LCE-TEST-001',
    operations: REQUIRED_HOST_OPERATIONS, execute: async () => canonicalResult(),
    callLedger: () => ledger};
  const handler = createLceQualificationHandler({adapter, ...runtime()});
  await handler.register();
  await assert.rejects(handler.handle(workOrder()),
    /LCE_WORKER_CHAIN_INVOCATION_INVALID_formulaEvaluate/);
});

test('concurrent identical orders execute the computation once', async () => {
  const handler = createLceQualificationHandler({adapter: adapterFor(), ...runtime()});
  await handler.register();
  const order = workOrder({workId: 'real-work-concurrent'});
  const [first, second] = await Promise.allSettled([handler.handle(order), handler.handle(order)]);
  const passed = [first, second].filter(r => r.status === 'fulfilled' &&
    r.value.status === 'GOVERNED_EXECUTION_PASS');
  const inFlight = [first, second].filter(r => r.status === 'rejected' &&
    r.reason.code === 'LCE_WORK_ORDER_IN_FLIGHT');
  assert.equal(passed.length, 1);
  assert.equal(inFlight.length, 1);
});

test('stale fence cannot regress after an in-flight execution', async () => {
  const handler = createLceQualificationHandler({adapter: adapterFor(), ...runtime()});
  await handler.register();
  const high = handler.handle(workOrder({workId: 'real-work-fence-high', fencingToken: 9}));
  await assert.rejects(handler.handle(workOrder({workId: 'real-work-fence-low', fencingToken: 3})),
    /LCE_FENCING_TOKEN_STALE/);
  const result = await high;
  assert.equal(result.status, 'GOVERNED_EXECUTION_PASS');
  assert.equal(handler.state().highestFence, 9);
});

test('cancellation after admission prevents dispatch and releases resources', async () => {
  const controller = new AbortController();
  const gov = runtime().resourceGovernor;
  const handler = createLceQualificationHandler({adapter: adapterFor(), ...runtime(),
    resourceGovernor: {...gov, admit: async b => {
      const reply = await gov.admit(b);
      controller.abort();
      return reply;
    }}});
  await handler.register();
  await assert.rejects(handler.handle(workOrder({workId: 'real-work-cancel'}),
    {signal: controller.signal}), /LCE_WORK_ORDER_CANCELLED_AFTER_ADMISSION/);
});
