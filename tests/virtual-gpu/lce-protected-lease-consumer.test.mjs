/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.PROTECTED_LEASE_CONSUMER.TEST.V1
WHAT: Qualify consumer-side stages against the published protected-mutation interface shape.
WHY: Signature, availability, consumption, execution and release must not be conflated.
WHO: Creator-authorized LeeWay engineering; authority stub is TEST_ONLY, not an issuer.
WHERE: tests/virtual-gpu/lce-protected-lease-consumer.test.mjs
WHEN: 2026-12-14.
LICENSE: MIT
ASSURANCE: Source-level consumer tests only; no production lease or protected operation.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProtectedLeaseConsumer, TEST_ONLY_CLASSIFICATION,
  LEASE_STAGES} from '../../contracts/lce-protected-lease-consumer.mjs';

const expected = Object.freeze({
  ownerId: 'owner-1', issuerId: 'issuer-1', tenantId: 'tenant-a', executorId: 'executor-1',
  operation: 'provider.repair', targetResource: 'continuum-store-1', providerId: 'continuum',
  databaseIdentity: 'continuum-db', sourceRevision: 'f5e85968',
  sourceDigest: 'a'.repeat(64), preStateDigest: 'b'.repeat(64)
});
const envelope = Object.freeze({leaseId: 'lease-1', ...expected});
const binding = () => ({envelope: {...envelope}});

function authority(overrides = {}) {
  const calls = [];
  return {calls,
    verifyLease: async () => { calls.push('verifyLease'); return {status: 'PASS', verified: true,
      classification: TEST_ONLY_CLASSIFICATION, ...expected, leaseId: 'lease-1'}; },
    consume: async () => { calls.push('consume'); return {status: 'PASS', consumed: true,
      leaseId: 'lease-1', fenceToken: 7}; },
    release: async () => { calls.push('release'); return {status: 'PASS'}; },
    ...overrides};
}

test('TEST_ONLY grants are rejected at the production boundary', async () => {
  const auth = authority();
  const consumer = createProtectedLeaseConsumer({authority: auth, expected});
  const verified = await consumer.verify(binding());
  assert.equal(verified.status, 'TEST_ONLY_REJECTED_AT_PRODUCTION_BOUNDARY');
  assert.deepEqual(auth.calls, ['verifyLease']);
  assert.deepEqual([...LEASE_STAGES].length, 5);
});

test('strict identity binding blocks consumption before any mutation', async () => {
  const auth = authority({verifyLease: async () => {
    auth.calls.push('verifyLease');
    return {status: 'PASS', verified: true,
      classification: 'PRODUCTION', ...expected, tenantId: 'tenant-other', leaseId: 'lease-1'};
  }});
  const consumer = createProtectedLeaseConsumer({authority: auth, expected});
  const verified = await consumer.verify(binding());
  assert.equal(verified.status, 'LEASE_IDENTITY_MISMATCH');
  assert.equal(verified.field, 'tenantId');
  assert.deepEqual(auth.calls, ['verifyLease']);
});

test('valid signature does not imply consumption', async () => {
  const auth = authority();
  const consumer = createProtectedLeaseConsumer({authority: auth, expected, allowTestOnly: true});
  const verified = await consumer.verify(binding());
  assert.equal(verified.status, 'SIGNATURE_VERIFIED');
  assert.deepEqual(auth.calls, ['verifyLease']);
  const consumed = await consumer.consume(binding());
  assert.equal(consumed.status, 'LEASE_CONSUMED');
  assert.equal(consumed.fenceToken, 7);
  assert.deepEqual(auth.calls, ['verifyLease', 'verifyLease', 'consume']);
});

test('concurrent consumption attempts yield exactly one consumed lease', async () => {
  let consumed = 0;
  const auth = authority({consume: async () => {
    auth.calls.push('consume');
    consumed += 1;
    return consumed === 1 ? {status: 'PASS', consumed: true, leaseId: 'lease-1', fenceToken: 7}
      : {status: 'DENIED', reason: 'ALREADY_CONSUMED'};
  }});
  const consumer = createProtectedLeaseConsumer({authority: auth, expected, allowTestOnly: true});
  const [first, second] = await Promise.allSettled([
    consumer.consume(binding()), consumer.consume(binding())]);
  assert.equal(first.value.status, 'LEASE_CONSUMED');
  assert.equal(second.value.status, 'LEASE_CONSUMPTION_FAILED');
  assert.equal(second.value.reason, 'ALREADY_CONSUMED');
  assert.equal(consumed, 2);
});

test('a failed protected operation never restores a consumed lease', async () => {
  const auth = authority();
  const consumer = createProtectedLeaseConsumer({authority: auth, expected, allowTestOnly: true});
  const outcome = await consumer.runProtected(binding(), async () => {
    throw Object.assign(new Error('PROVIDER_REPAIR_FAILED'), {code: 'PROVIDER_REPAIR_FAILED'});
  });
  assert.equal(outcome.status, 'PROTECTED_OPERATION_FAILED');
  assert.equal(outcome.reconciliationRequired, true);
  assert.equal(outcome.releaseRequired, true);
  assert.equal(auth.calls.includes('release'), false);
});

test('unverified release requires reconciliation after operation completion', async () => {
  const auth = authority({release: async () => { auth.calls.push('release'); return {status: 'FAILED'}; }});
  const consumer = createProtectedLeaseConsumer({authority: auth, expected, allowTestOnly: true});
  const outcome = await consumer.runProtected(binding(), async () => ({status: 'REPAIR_DONE'}));
  assert.equal(outcome.status, 'LEASE_RELEASE_UNVERIFIED');
  assert.equal(outcome.reconciliationRequired, true);
  assert.equal(outcome.operationResult.status, 'REPAIR_DONE');
});

test('successful protected operation completes with verified release', async () => {
  const auth = authority();
  const consumer = createProtectedLeaseConsumer({authority: auth, expected, allowTestOnly: true});
  const outcome = await consumer.runProtected(binding(), async () => ({status: 'REPAIR_DONE'}));
  assert.equal(outcome.status, 'PROTECTED_OPERATION_COMPLETED');
  assert.equal(outcome.releaseStatus, 'PASS');
  assert.deepEqual(auth.calls, ['verifyLease', 'consume', 'release']);
});

test('authority binding and expected identity fail closed', () => {
  assert.throws(() => createProtectedLeaseConsumer({authority: {}, expected}),
    /LCE_PROTECTED_AUTHORITY_BINDING_INVALID/);
  assert.throws(() => createProtectedLeaseConsumer({authority: authority(), expected: {}}),
    /LCE_PROTECTED_EXPECTED_FIELD_INVALID_ownerId/);
});
