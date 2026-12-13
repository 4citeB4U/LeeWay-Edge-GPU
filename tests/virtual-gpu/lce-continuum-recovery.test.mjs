/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.TESTS
TAG: LEEWAY.LCE.CONTINUUM_RECOVERY.TEST.V1
WHAT: Validate Continuum carrier/storage failure and uncertain-write consumer behavior.
WHY: A responding carrier with unavailable storage must not produce duplicate evidence.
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

const provider = (overrides = {}) => ({
  status: async () => ({carrierHttpStatus: 200, providerHttpStatus: 200, providerState: 'READY'}),
  readback: async id => ({status: 'PASS', receiptId: id, contentSha256: 'a'.repeat(64)}),
  ...overrides
});
const request = () => ({requestId: 'req-1', tenant: 'tenant-a', workId: 'work-1'});

test('carrier health alone is not provider readiness', () => {
  assert.deepEqual(classifyContinuumAvailability({carrierHttpStatus: 200,
    providerHttpStatus: 409, providerState: 'UNAVAILABLE'}),
    {status: 'STORAGE_UNAVAILABLE', admitted: false});
  assert.equal(classifyContinuumAvailability({carrierHttpStatus: 200,
    providerHttpStatus: 200, providerState: 'READY'}).admitted, true);
  assert.equal(classifyContinuumAvailability({carrierHttpStatus: 0}).status, 'CARRIER_UNAVAILABLE');
});

test('unavailable storage blocks admission without fallback', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    status: async () => ({carrierHttpStatus: 200, providerHttpStatus: 409,
      providerState: 'UNAVAILABLE'})})});
  const result = await guard.beforeAdmission(request());
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reason, 'STORAGE_UNAVAILABLE');
});

test('prior receipt without readback blocks replay admission', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    readback: async () => ({status: 'BLOCKED', reason: 'STORAGE_UNAVAILABLE'})}),
    priorReceipt: 'receipt-1'});
  const result = await guard.beforeAdmission(request());
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reason, 'PRIOR_RECEIPT_READBACK_UNAVAILABLE');
});

test('committed write without readback stays uncertain and cannot be retried', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider({
    readback: async () => ({status: 'BLOCKED'})})});
  const result = await guard.afterWrite({status: 'PASS', receiptId: 'receipt-2'});
  assert.equal(result.status, 'UNCERTAIN_EXECUTION_CUSTODY');
  assert.equal(result.retryAllowed, false);
  assert.equal((await guard.afterWrite({status: 'FAILED', reason: 'REJECTED'})).retryAllowed, false);
});

test('authorized recovery requires exact readback before resuming', async () => {
  const guard = createContinuumRecoveryGuard({provider: provider()});
  const verified = await guard.afterAuthorizedRecovery('receipt-3');
  assert.equal(verified.status, 'RECOVERY_READBACK_VERIFIED');
  const blocked = createContinuumRecoveryGuard({provider: provider({
    readback: async () => ({status: 'BLOCKED'})})});
  assert.equal((await blocked.afterAuthorizedRecovery('receipt-3')).reason,
    'RECOVERY_READBACK_UNVERIFIED');
});
