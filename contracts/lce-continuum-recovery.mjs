/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.RECOVERY_CONSUMER
TAG: LEEWAY.LCE.CONTINUUM_RECOVERY.V2_CORRELATION
WHAT: Classify Continuum failure and correlate every readback with the governed request.
WHY: A successful status alone cannot establish that evidence belongs to this work.
WHO: Creator-authorized LeeWay engineering; Continuum owner owns storage repair.
WHERE: contracts/lce-continuum-recovery.mjs
WHEN: 2026-12-13.
HOW: Fail closed on missing/mismatched identity, digest or provenance; no blind retry.
LICENSE: MIT
ASSURANCE: Consumer boundary only; no production storage operation is performed here.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const HEX = /^[a-f0-9]{64}$/;
const CORRELATION_FIELDS = ['requestId', 'workId', 'tenantId', 'receiptId', 'contentSha256'];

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

function requireCorrelation(expected, readback) {
  if (!expected || typeof expected !== 'object') fail('LCE_CONTINUUM_EXPECTED_INVALID');
  for (const field of CORRELATION_FIELDS) {
    const value = expected[field];
    if (typeof value !== 'string' || !value.trim() || (field === 'contentSha256' && !HEX.test(value))) {
      fail(`LCE_CONTINUUM_CORRELATION_FIELD_MISSING_${field}`);
    }
    if (!readback || readback[field] !== value) fail(`LCE_CONTINUUM_CORRELATION_MISMATCH_${field}`);
  }
  return true;
}

export function createContinuumRecoveryGuard({provider, priorReceipt = null} = {}) {
  if (!provider || typeof provider.status !== 'function' || typeof provider.readback !== 'function') {
    fail('LCE_CONTINUUM_RECOVERY_PROVIDER_INVALID');
  }
  let activeRequest = null;
  const bind = request => Object.freeze({requestId: request.requestId,
    workId: request.workId, tenantId: request.tenantId});

  async function beforeAdmission(request) {
    if (!request || !ID.test(request.requestId ?? '')) fail('LCE_CONTINUUM_REQUEST_ID_INVALID');
    const availability = await provider.status();
    const classified = classifyContinuumAvailability(availability);
    if (!classified.admitted) return {status: 'BLOCKED', reason: classified.status};
    if (priorReceipt) {
      for (const field of ['requestId', 'workId', 'tenantId']) {
        if (priorReceipt[field] !== request[field]) {
          return {status: 'BLOCKED', reason: `REPLAY_REQUEST_MISMATCH_${field}`};
        }
      }
      const readback = await provider.readback(priorReceipt.receiptId);
      if (!readback || readback.status !== 'PASS') {
        return {status: 'BLOCKED', reason: 'PRIOR_RECEIPT_READBACK_UNAVAILABLE'};
      }
      requireCorrelation(priorReceipt, readback);
      activeRequest = bind(request);
      return {status: 'REPLAY_GUARD_PASS', priorReceipt, readback};
    }
    activeRequest = bind(request);
    return {status: 'ADMISSION_ALLOWED'};
  }

  async function afterWrite(outcome) {
    if (!outcome || typeof outcome.status !== 'string') fail('LCE_CONTINUUM_WRITE_OUTCOME_INVALID');
    if (!activeRequest) fail('LCE_CONTINUUM_NO_AUTHORIZED_ADMISSION');
    if (outcome.status === 'PASS') {
      const readback = await provider.readback(outcome.receiptId);
      if (!readback || readback.status !== 'PASS') {
        return {status: 'UNCERTAIN_EXECUTION_CUSTODY', retryAllowed: false,
          reason: 'WRITE_COMMITTED_READBACK_UNAVAILABLE'};
      }
      requireCorrelation({...activeRequest, receiptId: outcome.receiptId,
        contentSha256: outcome.contentSha256}, readback);
      return {status: 'EVIDENCE_ADMITTED', receiptId: outcome.receiptId, readback};
    }
    return {status: 'WRITE_NOT_COMMITTED', retryAllowed: false, reason: outcome.reason ?? 'WRITE_FAILED'};
  }

  async function afterAuthorizedRecovery(recovery) {
    if (!recovery || !ID.test(recovery.requestId ?? '')) fail('LCE_CONTINUUM_REQUEST_ID_INVALID');
    if (!activeRequest || recovery.requestId !== activeRequest.requestId) {
      fail('LCE_CONTINUUM_RECOVERY_REQUEST_MISMATCH');
    }
    const availability = await provider.status();
    const classified = classifyContinuumAvailability(availability);
    if (!classified.admitted) return {status: 'BLOCKED', reason: classified.status};
    const readback = await provider.readback(recovery.receiptId);
    if (!readback || readback.status !== 'PASS') {
      return {status: 'BLOCKED', reason: 'RECOVERY_READBACK_UNVERIFIED'};
    }
    requireCorrelation({...activeRequest, receiptId: recovery.receiptId,
      contentSha256: recovery.contentSha256}, readback);
    return {status: 'RECOVERY_READBACK_VERIFIED', requestId: recovery.requestId, readback};
  }

  return Object.freeze({schema: 'leeway.lce.continuum-recovery.v2',
    operations: Object.freeze(['classifyAvailability', 'beforeAdmission', 'afterWrite', 'afterAuthorizedRecovery']),
    beforeAdmission, afterWrite, afterAuthorizedRecovery});
}
