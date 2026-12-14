/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.TESTS
TAG: LEEWAY.LCE.CONTINUUM_RECOVERY.TEST.V2_CORRELATION
WHAT: Validate Continuum failure classification and exact readback identity correlation.
WHY: Status PASS alone must not admit evidence from a different request or receipt.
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
const provider = (overrides = {}) => ({
  status: async () => ready,
  readback: async () => readback({}), ...overrides
});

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
  const result = await guard.beforeAdmission({requestId: 'req-1'});
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reason, 'STORAGE_UNAVAILABLE');
});

test('prior-receipt replay requires exact identity and digest correlation', async () => {
  const prior = base();
  const good = createContinuumRecoveryGuard({provider: provider(), priorReceipt: prior});
  assert.equal((await good.beforeAdmission({requestId: 'req-1'})).status, 'REPLAY_GUARD_PASS');
  for (const field of ['requestId', 'workId', 'tenantId', 'receiptId', 'contentSha256']) {
    const bad = createContinuumRecoveryGuard({provider: provider({
      readback: async () => readback({[field]: 'different'})}), priorReceipt: prior});
    await assert.rejects(bad.beforeAdmission({requestId: 'req-1'}),
      new RegExp(`LCE_CONTINUUM_CORRELATION_MISMATCH_${field}`));
  }
});

test('post-write admission correlates receipt identity and content digest', async () => {
  const outcome = {...base(), status: 'PASS'};
  const good = createContinuumRecoveryGuard({provider: provider()});
  assert.equal((await good.afterWrite(outcome)).status, 'EVIDENCE_ADMITTED');
  const substituted = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({receiptId: 'receipt-2'})})});
  await assert.rejects(substituted.afterWrite(outcome), /LCE_CONTINUUM_CORRELATION_MISMATCH_receiptId/);
  const changed = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({contentSha256: 'b'.repeat(64)})})});
  await assert.rejects(changed.afterWrite(outcome), /LCE_CONTINUUM_CORRELATION_MISMATCH_contentSha256/);
});

test('uncertain commit remains non-retryable', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    readback: async () => ({status: 'BLOCKED'})})});
  const result = await guard.afterWrite({...base(), status: 'PASS'});
  assert.equal(result.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(result.retryAllowed, false);
  assert.equal((await guard.afterWrite({status: 'FAILED', reason: 'REJECTED'})).retryAllowed, false);
});

test('authorized recovery correlates the exact request and receipt', async () => {
  const recovery = base();
  const good = createContinuumRecoveryGuard({provider: provider()});
  assert.equal((await good.afterAuthorizedRecovery(recovery)).status, 'RECOVERY_READBACK_VERIFIED');
  const wrongRequest = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({requestId: 'req-2'})})});
  await assert.rejects(wrongRequest.afterAuthorizedRecovery(recovery),
    /LCE_CONTINUUM_CORRELATION_MISMATCH_requestId/);
  const wrongReceipt = createContinuumRecoveryGuard({provider: provider({
    readback: async () => readback({receiptId: 'receipt-2'})})});
  await assert.rejects(wrongReceipt.afterAuthorizedRecovery(recovery),
    /LCE_CONTINUUM_CORRELATION_MISMATCH_receiptId/);
});

test('missing correlation fields fail closed', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider()});
  await assert.rejects(guard.afterWrite({status: 'PASS', requestId: 'req-1', receiptId: 'receipt-1'}),
    /LCE_CONTINUUM_CORRELATION_FIELD_MISSING_workId/);
});
