/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.RECOVERY_CONSUMER
TAG: LEEWAY.LCE.CONTINUUM_RECOVERY.V1
WHAT: Classify Continuum carrier/storage failure and preserve uncertain write custody.
WHY: Carrier health 200 with storage 409 must not become duplicate or fabricated evidence.
WHO: Creator-authorized LeeWay engineering; Continuum owner owns storage repair.
WHERE: contracts/lce-continuum-recovery.mjs
WHEN: 2026-12-13.
HOW: Fail closed, no fallback database, no provider restart, replay-safe readback gates.
LICENSE: MIT
ASSURANCE: Consumer boundary only; no production storage operation is performed here.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

export function classifyContinuumAvailability({carrierHttpStatus, providerHttpStatus, providerState} = {}) {
  if (carrierHttpStatus !== 200) return {status: 'CARRIER_UNAVAILABLE', admitted: false};
  if (providerHttpStatus === 409 || providerState === 'UNAVAILABLE') {
    return {status: 'STORAGE_UNAVAILABLE', admitted: false};
  }
  if (providerHttpStatus !== 200 || providerState !== 'READY') {
    return {status: 'PROVIDER_STATE_UNVERIFIED', admitted: false};
  }
  return {status: 'PROVIDER_READY', admitted: true};
}

export function createContinuumRecoveryGuard({provider, priorReceipt = null} = {}) {
  if (!provider || typeof provider.status !== 'function' || typeof provider.readback !== 'function') {
    fail('LCE_CONTINUUM_RECOVERY_PROVIDER_INVALID');
  }

  async function beforeAdmission(request) {
    if (!request || !ID.test(request.requestId ?? '')) fail('LCE_CONTINUUM_REQUEST_ID_INVALID');
    const availability = await provider.status();
    const classified = classifyContinuumAvailability(availability);
    if (!classified.admitted) return {status: 'BLOCKED', reason: classified.status};
    if (priorReceipt) {
      const readback = await provider.readback(priorReceipt);
      if (!readback || readback.status !== 'PASS') {
        return {status: 'BLOCKED', reason: 'PRIOR_RECEIPT_READBACK_UNAVAILABLE'};
      }
      return {status: 'REPLAY_GUARD_PASS', priorReceipt, readback};
    }
    return {status: 'ADMISSION_ALLOWED'};
  }

  async function afterWrite(outcome) {
    if (!outcome || typeof outcome.status !== 'string') fail('LCE_CONTINUUM_WRITE_OUTCOME_INVALID');
    if (outcome.status === 'PASS') {
      const readback = await provider.readback(outcome.receiptId);
      if (!readback || readback.status !== 'PASS') {
        return {status: 'UNCERTAIN_EXECUTION_CUSTODY', retryAllowed: false,
          reason: 'WRITE_COMMITTED_READBACK_UNAVAILABLE'};
      }
      return {status: 'EVIDENCE_ADMITTED', receiptId: outcome.receiptId, readback};
    }
    return {status: 'WRITE_NOT_COMMITTED', retryAllowed: false, reason: outcome.reason ?? 'WRITE_FAILED'};
  }

  async function afterAuthorizedRecovery(requestId) {
    if (!ID.test(requestId ?? '')) fail('LCE_CONTINUUM_REQUEST_ID_INVALID');
    const availability = await provider.status();
    const classified = classifyContinuumAvailability(availability);
    if (!classified.admitted) return {status: 'BLOCKED', reason: classified.status};
    const readback = await provider.readback(requestId);
    if (!readback || readback.status !== 'PASS') {
      return {status: 'BLOCKED', reason: 'RECOVERY_READBACK_UNVERIFIED'};
    }
    return {status: 'RECOVERY_READBACK_VERIFIED', requestId, readback};
  }

  return Object.freeze({schema: 'leeway.lce.continuum-recovery.v1',
    beforeAdmission, afterWrite, afterAuthorizedRecovery});
}
