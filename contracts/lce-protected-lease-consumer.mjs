/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.PROTECTED_LEASE_CONSUMER
TAG: LEEWAY.LCE.PROTECTED_LEASE_CONSUMER.V1
WHAT: Consumer-side compatibility with the published TEST_ONLY protected-mutation interface.
WHY: Signature, availability, consumption, execution and release are distinct lifecycle stages.
WHO: Creator-authorized LeeWay engineering; Codex retains authority-side ownership.
WHERE: contracts/lce-protected-lease-consumer.mjs
WHEN: 2026-12-14.
HOW: Bind an external authority object; never issue, renew or restore a lease locally.
LICENSE: MIT
ASSURANCE: Consumer contract only. TEST_ONLY must be rejected at the production boundary.
*/
export const TEST_ONLY_CLASSIFICATION = 'TEST_ONLY_NOT_PRODUCTION';
export const LEASE_STAGES = Object.freeze(['SIGNATURE_VERIFIED', 'LEASE_AVAILABLE',
  'LEASE_CONSUMED', 'PROTECTED_OPERATION_COMPLETED', 'LEASE_RELEASED']);

const fail = code => { const e = new Error(code); e.code = code; throw e; };
const same = (a, b) => typeof a === 'string' && a.length > 0 && a === b;
const IDENTITY_FIELDS = Object.freeze(['ownerId', 'issuerId', 'tenantId', 'executorId',
  'operation', 'targetResource', 'providerId', 'databaseIdentity', 'sourceRevision',
  'sourceDigest', 'preStateDigest']);
const REQUIRED_EXPECTED = Object.freeze(['ownerId', 'issuerId', 'tenantId',
  'operation', 'targetResource', 'sourceRevision', 'sourceDigest', 'preStateDigest']);

/**
 * authority must be the original published interface:
 *   verifyLease(envelope, expected, now)
 *   consume(envelope, expected, now)
 *   release(leaseId)
 * No issuer or persistent lease authority is created here.
 */
export function createProtectedLeaseConsumer({authority, expected,
  allowTestOnly = false, now = () => Date.now()} = {}) {
  if (!authority || typeof authority.verifyLease !== 'function' ||
      typeof authority.consume !== 'function' || typeof authority.release !== 'function') {
    fail('LCE_PROTECTED_AUTHORITY_BINDING_INVALID');
  }
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
    fail('LCE_PROTECTED_EXPECTED_INVALID');
  }
  for (const field of REQUIRED_EXPECTED) {
    if (!same(expected[field], expected[field])) fail(`LCE_PROTECTED_EXPECTED_FIELD_INVALID_${field}`);
  }

  async function verify(binding) {
    if (!binding || !binding.envelope) fail('LCE_PROTECTED_ENVELOPE_MISSING');
    const expectedForCall = {...expected, ...(binding.expected ?? {})};
    const verdict = await authority.verifyLease(binding.envelope, expectedForCall, now());
    if (!verdict || verdict.status !== 'PASS' || verdict.verified !== true) {
      return {status: 'SIGNATURE_INVALID', reason: verdict?.reason ?? 'VERDICT_NOT_PASS'};
    }
    if (verdict.classification === TEST_ONLY_CLASSIFICATION && !allowTestOnly) {
      return {status: 'TEST_ONLY_REJECTED_AT_PRODUCTION_BOUNDARY'};
    }
    for (const field of IDENTITY_FIELDS) {
      const value = verdict[field] ?? binding.envelope[field];
      if (value !== undefined && !same(value, expectedForCall[field])) {
        return {status: 'LEASE_IDENTITY_MISMATCH', field};
      }
    }
    return {status: 'SIGNATURE_VERIFIED',
      leaseId: verdict.leaseId ?? binding.envelope.leaseId,
      classification: verdict.classification ?? 'UNLABELLED'};
  }

  async function consume(binding) {
    const verified = await verify(binding);
    if (verified.status !== 'SIGNATURE_VERIFIED') {
      return {status: 'BLOCKED_BEFORE_CONSUMPTION', reason: verified.status, field: verified.field};
    }
    const reply = await authority.consume(binding.envelope, expected, now());
    if (!reply || reply.status !== 'PASS' || reply.consumed !== true) {
      return {status: 'LEASE_CONSUMPTION_FAILED',
        reason: reply?.reason ?? 'CONSUMPTION_NOT_CONFIRMED'};
    }
    return {status: 'LEASE_CONSUMED', leaseId: reply.leaseId ?? verified.leaseId,
      fenceToken: reply.fenceToken, stage: 'LEASE_CONSUMED'};
  }

  async function runProtected(binding, operation) {
    if (typeof operation !== 'function') fail('LCE_PROTECTED_OPERATION_INVALID');
    const consumed = await consume(binding);
    if (consumed.status !== 'LEASE_CONSUMED') {
      return {status: 'BLOCKED_BEFORE_PROTECTED_OPERATION', reason: consumed.status};
    }
    let operationResult;
    try {
      operationResult = await operation({leaseId: consumed.leaseId,
        fenceToken: consumed.fenceToken});
    } catch (error) {
      // A consumed lease is never silently restored to reusable status.
      return {status: 'PROTECTED_OPERATION_FAILED', leaseId: consumed.leaseId,
        error: error.code ?? error.message, releaseRequired: true,
        reconciliationRequired: true};
    }
    const released = await authority.release(consumed.leaseId);
    if (!released || released.status !== 'PASS') {
      return {status: 'LEASE_RELEASE_UNVERIFIED', leaseId: consumed.leaseId,
        operationResult, reconciliationRequired: true};
    }
    return {status: 'PROTECTED_OPERATION_COMPLETED', leaseId: consumed.leaseId,
      operationResult, releaseStatus: released.status,
      fenceToken: consumed.fenceToken};
  }

  return Object.freeze({
    verify,
    consume,
    runProtected,
    release: leaseId => authority.release(leaseId),
    stages: LEASE_STAGES
  });
}
