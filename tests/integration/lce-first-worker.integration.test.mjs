/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.INTEGRATION_TESTS
TAG: LEEWAY.LCE.FIRST_WORKER.INTEGRATION.V1
WHAT: Isolated integrated lifecycle test across adopted job, Formula and Continuum boundaries.
WHY: Demonstrate combined fail-closed behavior without production authorities or mining benchmark.
WHO: Creator-authorized LeeWay engineering; all providers here are TEST_ONLY.
WHERE: tests/integration/lce-first-worker.integration.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Development tests only; no genuine authority, receipt or production effect.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkplaneConsumer} from '../../contracts/lce-workplane-consumer.mjs';
import {createFormulaConsumer, canonicalInputHash} from '../../contracts/lce-formula-consumer.mjs';
import {createContinuumRecoveryGuard} from '../../contracts/lce-continuum-recovery.mjs';
import {createLceQualificationHandler} from '../../contracts/lce-qualification-handler.mjs';
import {REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';
import {verifyVeritasEvidence, verifyReceiptCustody, verifyLearningAdmission,
  recoveryDecision, INTERRUPTION_STAGES} from '../../contracts/lce-execution-lifecycle.mjs';
import {WORK_ORDER_SCHEMA} from '../../contracts/lce-qualification-handler.mjs';

const job = () => ({jobId: 'job-1', tenantId: 'tenant-a', workOrderId: 'work-1',
  workerId: 'LEEWAY-MINER-001', reservationId: 'res-1', allocationId: 'alloc-1',
  resourceId: 'cpu-matrix-1', fencingToken: 5, routeDigest: 'a'.repeat(64),
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  authorizationProvenance: 'TEST_ONLY_GRANT'});
const workplane = () => createWorkplaneConsumer({client: {getJob: async id => job({jobId: id})},
  validateJobAuthority: async j => ({status: 'PASS', ...j})});
const matrix = () => Array.from({length: 16}, (_, i) =>
  Array.from({length: 6}, (_, j) => (i * 6 + j) % 70));
const provenance = () => ({source: 'TEST_ONLY_CONTRACT', mapping: 'raw-base64-v1',
  authorization: 'TEST_ONLY_NOT_AUTHORIZATION'});
const formula = calls => createFormulaConsumer({client: {
  health: async () => ({formula: 'LEEWAY-FORMULA-v1.0', status: 'LEEWAY_FORMULA_V1_PASS'}),
  evaluate: async () => { calls.evaluate += 1; return {result: {
    formulaId: 'LEEWAY-FORMULA-v1.0', adapterId: 'raw-base64-v1',
    inputHash: canonicalInputHash(matrix()), resultHash: 'c'.repeat(64),
    decimalState: [4, 50, 63, 59, 48, 69], base64State: ['E', 'y', '/', '7', 'w', 'BF'],
    receiptPath: 'test://receipt', evaluatedAt: '2026-12-13T00:00:00Z'}}; }
}});
const evidence = {requestId: 'req-int', workId: 'work-int-1', tenantId: 'tenant-a',
  receiptId: 'receipt-int', contentSha256: 'a'.repeat(64)};
const continuum = status => ({status: async () => status,
  readback: async () => ({status: 'PASS', ...evidence})});
const adapter = () => {
  const ledger = REQUIRED_HOST_OPERATIONS.flatMap(operation =>
    operation === 'veritasVerify'
      ? [0, 1].map(i => ({operation, requestId: 'req-int-1', replySha256: 'a'.repeat(64),
        elapsedNanoseconds: 1 + i, providerOrigin: 'TEST_ONLY'}))
      : [{operation, requestId: 'req-int-1', replySha256: 'a'.repeat(64),
        elapsedNanoseconds: 1, providerOrigin: 'TEST_ONLY'}]);
  return {capability: 'leeway.gpu.software.compute', instanceId: 'LCE-TEST-001',
    operations: REQUIRED_HOST_OPERATIONS,
    execute: async () => ({status: 'FULL_CHAIN_CONSUMER_CHECKS_PASS', productionAccepted: false,
      independentProductionCertificate: false, requestId: 'req-int-1',
      inputSha256: 'b'.repeat(64), resultSha256: 'a'.repeat(64),
      continuumRecordId: 'continuum-int', receiptId: 'ra-int', learningEventId: 'learning-int',
      backend: 'LEEWAY_SOFTWARE_HOST_CPU', externalGpuProvider: false}),
    callLedger: () => ledger.map(entry => ({...entry}))};
};
const handlerDeps = () => ({adapter: adapter(),
  supervisor: {register: async d => ({status: 'PASS', handlerId: d.handlerId}),
    authorize: async b => ({status: 'PASS', requestId: b.requestId, ownerGrantId: b.ownerGrantId}),
    checkpoint: async b => ({status: 'PASS', ...b})},
  workplane: {submit: async b => ({status: 'ACCEPTED', workId: b.workId}),
    readback: async b => ({status: 'PASS', resultSha256: b.checkpoint?.resultSha256}),
    cancel: async () => ({status: 'CANCELLED'})},
  resourceGovernor: {admit: async b => ({status: 'PASS', workId: b.workId}),
    release: async () => ({status: 'PASS'})}});

test('adopted test job flows through Formula evaluation and replay in order', async () => {
  const calls = {evaluate: 0};
  const adopted = await workplane().adopt('job-1');
  assert.equal(adopted.dispatchState, 'NOT_DISPATCHED');
  const consumer = formula(calls);
  const request = {adapterId: 'raw-base64-v1', input: {matrix: matrix()}};
  const first = await consumer.formulaEvaluate(request, provenance());
  const replay = await consumer.formulaReplayVerify(request, provenance(), first);
  assert.equal(replay.status, 'FORMULA_REPLAY_VERIFIED');
  assert.equal(calls.evaluate, 2);
});

test('invalid Formula matrix blocks before evaluator invocation', async () => {
  const calls = {evaluate: 0};
  const sparse = matrix(); delete sparse[4][2];
  await assert.rejects(formula(calls).formulaEvaluate({adapterId: 'raw-base64-v1',
    input: {matrix: sparse}}, provenance()), /LCE_FORMULA_ROW_SPARSE/);
  assert.equal(calls.evaluate, 0);
});

test('storage unavailable and uncertain commit block integrated admission without retry', async () => {
  const blocked = createContinuumRecoveryGuard({provider: continuum({carrierHttpStatus: 200,
    providerHttpStatus: 409, providerState: 'UNAVAILABLE'})});
  assert.equal((await blocked.beforeAdmission({requestId: 'req-1'})).reason, 'STORAGE_UNAVAILABLE');
  const uncertain = createContinuumRecoveryGuard({provider: continuum({carrierHttpStatus: 200,
    providerHttpStatus: 200, providerState: 'READY'})});
  await uncertain.beforeAdmission({requestId: 'req-int', workId: 'work-int-1', tenantId: 'tenant-a'});
  const outcome = await uncertain.afterWrite({status: 'PASS', ...evidence});
  assert.equal(outcome.status, 'EVIDENCE_ADMITTED');
  const noReadback = createContinuumRecoveryGuard({provider: {status: async () =>
    ({carrierHttpStatus: 200, providerHttpStatus: 200, providerState: 'READY'}),
    readback: async () => ({status: 'BLOCKED'})}});
  await noReadback.beforeAdmission({requestId: 'req-int', workId: 'work-int-1', tenantId: 'tenant-a'});
  const uncertainWrite = await noReadback.afterWrite({status: 'PASS', ...evidence});
  assert.equal(uncertainWrite.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(uncertainWrite.retryAllowed, false);
});

test('missing, expired and substituted Veritas evidence cannot promote output', () => {
  const pre = {status: 'PASS', verdict: 'PASS', phase: 'PRE', workId: 'work-int-1',
    requestId: 'req-int-1', expiresAt: Date.now() + 60000};
  const post = {...pre, phase: 'POST'};
  assert.equal(verifyVeritasEvidence({pre, post, workId: 'work-int-1',
    requestId: 'req-int-1'}).status, 'VERIFIED');
  assert.equal(verifyVeritasEvidence({pre: null, post, workId: 'work-int-1',
    requestId: 'req-int-1'}).reason, 'VERITAS_WORK_CORRELATION_MISMATCH');
  assert.equal(verifyVeritasEvidence({pre: {...pre, expiresAt: Date.now() - 1}, post,
    workId: 'work-int-1', requestId: 'req-int-1'}).reason, 'VERITAS_EVIDENCE_EXPIRED');
  assert.equal(verifyVeritasEvidence({pre, post: {...post, workId: 'other'},
    workId: 'work-int-1', requestId: 'req-int-1'}).reason, 'VERITAS_WORK_CORRELATION_MISMATCH');
  assert.equal(verifyVeritasEvidence({pre, post: {...post, verdict: 'FAIL'},
    workId: 'work-int-1', requestId: 'req-int-1'}).reason, 'VERITAS_PHASE_MISMATCH');
});

test('receipt append alone does not establish completion and substituted readback is rejected', () => {
  const append = {status: 'PASS', receiptId: 'ra-1', workId: 'work-int-1',
    tenantId: 'tenant-a', evidenceSha256: 'd'.repeat(64)};
  const good = verifyReceiptCustody({append, readback: {...append},
    workId: 'work-int-1', tenantId: 'tenant-a', evidenceSha256: 'd'.repeat(64)});
  assert.equal(good.status, 'RECEIPT_CUSTODY_VERIFIED');
  const substituted = verifyReceiptCustody({append, readback: {...append, receiptId: 'ra-2'},
    workId: 'work-int-1', tenantId: 'tenant-a', evidenceSha256: 'd'.repeat(64)});
  assert.equal(substituted.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(substituted.retryAllowed, false);
  const mismatched = verifyReceiptCustody({append, readback: {...append,
    evidenceSha256: 'e'.repeat(64)}, workId: 'work-int-1', tenantId: 'tenant-a',
    evidenceSha256: 'd'.repeat(64)});
  assert.equal(mismatched.reason, 'RECEIPT_READBACK_CORRELATION_MISMATCH');
  assert.equal(verifyReceiptCustody({append, readback: null, workId: 'work-int-1',
    tenantId: 'tenant-a', evidenceSha256: 'd'.repeat(64)}).retryAllowed, false);
});

test('signed delivery acknowledgment does not replace Learning admission', () => {
  const ack = {status: 'PASS', workId: 'work-int-1'};
  const pending = verifyLearningAdmission({admission: null, deliveryAcknowledgment: ack,
    workId: 'work-int-1'});
  assert.equal(pending.status, 'PENDING_ADMISSION');
  assert.equal(pending.retryAllowed, false);
  const admitted = verifyLearningAdmission({admission: {status: 'PASS', workId: 'work-int-1',
    requestId: 'work-int-1', eventId: 'learning-1'}, deliveryAcknowledgment: ack,
    workId: 'work-int-1'});
  assert.equal(admitted.status, 'LEARNING_ADMITTED');
  assert.equal(admitted.deliveryAcknowledgment, 'PASS');
  const mismatched = verifyLearningAdmission({admission: {status: 'PASS', workId: 'other',
    requestId: 'other', eventId: 'learning-2'}, deliveryAcknowledgment: ack,
    workId: 'work-int-1'});
  assert.equal(mismatched.status, 'PENDING_ADMISSION');
});

test('interruptions at all nine boundaries preserve identity and uncertain custody', () => {
  assert.equal(INTERRUPTION_STAGES.length, 9);
  for (const stage of INTERRUPTION_STAGES) {
    const decision = recoveryDecision({stage});
    assert.ok(['SAFE_CANCEL', 'UNCERTAIN_EXECUTION_CUSTODY'].includes(decision.status));
    assert.equal(decision.retryAllowed, stage === 'BEFORE_DISPATCH' || stage === 'AFTER_RESERVATION');
    assert.equal(decision.stage, stage);
  }
  const uncertain = recoveryDecision({stage: 'CONTINUUM_PERSISTENCE',
    evidence: {committed: true, verified: false}});
  assert.equal(uncertain.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(uncertain.retryAllowed, false);
  assert.equal(recoveryDecision({stage: 'AFTER_EXECUTION', evidence: {completed: true}}).status,
    'ALREADY_COMPLETED');
  assert.equal(recoveryDecision({stage: 'OUTPUT_VERIFICATION', evidence: {verified: true}}).status,
    'SAFE_CONTINUE');
});

test('qualification handler rejects missing registration, stale fence and duplicate work', async () => {
  const deps = handlerDeps();
  const handler = createLceQualificationHandler(deps);
  const order = () => ({schema: WORK_ORDER_SCHEMA, workId: 'work-int-1',
    requestId: 'req-int-1', sourceSha256: 'a'.repeat(64), size: 2,
    A: Float32Array.of(1, 2, 3, 4), B: Float32Array.of(5, 6, 7, 8),
    ownerGrantId: 'TEST_ONLY_GRANT', fencingToken: 5, leaseTtlMs: 30000});
  await assert.rejects(handler.handle(order()), /LCE_HANDLER_NOT_REGISTERED/);
  await handler.register();
  const first = await handler.handle(order());
  assert.equal(first.status, 'GOVERNED_EXECUTION_PASS');
  assert.equal((await handler.handle(order())).status, 'REPLAYED');
  await assert.rejects(handler.handle({...order(), workId: 'work-int-2', fencingToken: 5}),
    /LCE_FENCING_TOKEN_STALE/);
});
