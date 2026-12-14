/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.TESTS
TAG: LEEWAY.LCE.CONTINUUM_RECOVERY.TEST.V3_REQUEST_BINDING
WHAT: Validate Continuum failure classification and lifecycle-bound readback correlation.
WHY: Status PASS alone must not admit evidence from an unrelated request or receipt.
WHO: Creator-authorized LeeWay engineering; synthetic provider is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-continuum-recovery.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Development tests only; no production Continuum operation.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyContinuumAvailability,
  createContinuumRecoveryGuard} from '../../contracts/lce-continuum-recovery.mjs';

const base = () => ({requestId: 'req-1', workId: 'work-1', tenantId: 'tenant-a',
  receiptId: 'receipt-1', contentSha256: 'a'.repeat(64)});
const readback = overrides => ({status: 'PASS', ...base(), ...overrides});
const ready = {carrierHttpStatus: 200, providerHttpStatus: 200, providerState: 'READY'};
const provider = (overrides = {}) => ({status: async () => ready,
  readback: async () => readback({}), ...overrides});
const admit = guard => guard.beforeAdmission({requestId: 'req-1', workId: 'work-1',
  tenantId: 'tenant-a'});

test('carrier health alone is not provider readiness', () => {
  assert.deepEqual(classifyContinuumAvailability({carrierHttpStatus: 200,
    providerHttpStatus: 409, providerState: 'UNAVAILABLE'}),
    {status: 'STORAGE_UNAVAILABLE', admitted: false});
  assert.equal(classifyContinuumAvailability(ready).admitted, true);
  assert.equal(classifyContinuumAvailability({carrierHttpStatus: 0}).status, 'CARRIER_UNAVAILABLE');
});

test('unavailable storage blocks admission without fallback', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    status: async () => ({carrierHttpStatus: 200, providerHttpStatus: 409,
      providerState: 'UNAVAILABLE'})})});
  assert.equal((await guard.beforeAdmission({requestId: 'req-1'})).reason, 'STORAGE_UNAVAILABLE');
});

test('prior-receipt replay requires exact identity and digest correlation', async () => {
  const prior = base();
  const good = createContinuumRecoveryGuard({provider: provider(), priorReceipt: prior});
  assert.equal((await admit(good)).status, 'REPLAY_GUARD_PASS');
  const unrelated = createContinuumRecoveryGuard({provider: provider(), priorReceipt: prior});
  const result = await unrelated.beforeAdmission({requestId: 'UNRELATED',
    workId: 'work-1', tenantId: 'tenant-a'});
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reason, 'REPLAY_REQUEST_MISMATCH_requestId');
  for (const field of ['requestId', 'workId', 'tenantId', 'receiptId', 'contentSha256']) {
    const bad = createContinuumRecoveryGuard({provider: provider({
      readback: async () => readback({[field]: 'different'})}), priorReceipt: prior});
    await assert.rejects(admit(bad), new RegExp(`LCE_CONTINUUM_CORRELATION_MISMATCH_${field}`));
  }
});

test('post-write admission binds readback to the authorized request', async () => {
  const outcome = {...base(), status: 'PASS'};
  const good = createContinuumRecoveryGuard({provider: provider()});
  await admit(good);
  assert.equal((await good.afterWrite(outcome)).status, 'EVIDENCE_ADMITTED');

  const substituted = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({receiptId: 'receipt-2'})})});
  await admit(substituted);
  await assert.rejects(substituted.afterWrite(outcome), /LCE_CONTINUUM_CORRELATION_MISMATCH_receiptId/);

  const swappedWork = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({workId: 'other-work', tenantId: 'other-tenant'})})});
  await admit(swappedWork);
  await assert.rejects(swappedWork.afterWrite(outcome), /LCE_CONTINUUM_CORRELATION_MISMATCH_workId/);

  const changed = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({contentSha256: 'b'.repeat(64)})})});
  await admit(changed);
  await assert.rejects(changed.afterWrite(outcome), /LCE_CONTINUUM_CORRELATION_MISMATCH_contentSha256/);
});

test('uncertain commit remains non-retryable', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    readback: async () => ({status: 'BLOCKED'})})});
  await admit(guard);
  const result = await guard.afterWrite({...base(), status: 'PASS'});
  assert.equal(result.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(result.retryAllowed, false);
  assert.equal((await guard.afterWrite({status: 'FAILED', reason: 'REJECTED'})).retryAllowed, false);
});

test('authorized recovery correlates the original request and receipt', async () => {
  const recovery = base();
  const good = createContinuumRecoveryGuard({provider: provider()});
  await admit(good);
  assert.equal((await good.afterAuthorizedRecovery(recovery)).status, 'RECOVERY_READBACK_VERIFIED');

  const wrongRequest = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({requestId: 'req-2'})})});
  await admit(wrongRequest);
  await assert.rejects(wrongRequest.afterAuthorizedRecovery({...recovery, requestId: 'req-2'}),
    /LCE_CONTINUUM_(RECOVERY_REQUEST_MISMATCH|CORRELATION_MISMATCH_requestId)/);

  const wrongReceipt = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({receiptId: 'receipt-3'})})});
  await admit(wrongReceipt);
  await assert.rejects(wrongReceipt.afterAuthorizedRecovery({...recovery, receiptId: 'receipt-2'}),
    /LCE_CONTINUUM_CORRELATION_MISMATCH_receiptId/);
});

test('writes without an authorized admission fail closed', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider()});
  await assert.rejects(guard.afterWrite({...base(), status: 'PASS'}),
    /LCE_CONTINUUM_NO_AUTHORIZED_ADMISSION/);
  await assert.rejects(guard.afterAuthorizedRecovery(base()),
    /LCE_CONTINUUM_RECOVERY_REQUEST_MISMATCH/);
});
