/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.EXECUTION_LIFECYCLE
TAG: LEEWAY.LCE.LIFECYCLE_GATES.V1
WHAT: Consumer gates for Veritas, receipt custody, Learning pending and interruption recovery.
WHY: A component PASS must not promote work whose authority chain is incomplete.
WHO: Creator-authorized LeeWay engineering; providers supplied by owners, TEST_ONLY in tests.
WHERE: contracts/lce-execution-lifecycle.mjs
WHEN: 2026-12-13.
HOW: Fail closed on missing/mismatched evidence; preserve uncertain custody and no blind retry.
LICENSE: MIT
ASSURANCE: Consumer gate helper only; no verifier, receipt or Learning authority is created.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
export const INTERRUPTION_STAGES = Object.freeze(['BEFORE_DISPATCH', 'AFTER_RESERVATION',
  'AFTER_EXECUTION', 'AFTER_FORMULA', 'OUTPUT_VERIFICATION', 'CONTINUUM_PERSISTENCE',
  'RECEIPT_PERSISTENCE', 'BEFORE_LEARNING', 'BEFORE_SUPERVISOR_COMPLETION']);

const same = (a, b) => a === b && typeof a === 'string' && a.length > 0;

export function verifyVeritasEvidence({pre, post, workId, requestId, now = Date.now()} = {}) {
  if (!pre || !post || !same(pre.workId, workId) || !same(post.workId, workId) ||
      !same(pre.requestId, requestId) || !same(post.requestId, requestId)) {
    return {status: 'BLOCKED', reason: 'VERITAS_WORK_CORRELATION_MISMATCH'};
  }
  if (pre.status !== 'PASS' || post.status !== 'PASS') {
    return {status: 'BLOCKED', reason: 'VERITAS_DECISION_NOT_PASS'};
  }
  if (Number.isFinite(pre.expiresAt) && pre.expiresAt <= now) {
    return {status: 'BLOCKED', reason: 'VERITAS_EVIDENCE_EXPIRED'};
  }
  if (pre.phase !== 'PRE' || post.phase !== 'POST' ||
      pre.verdict !== 'PASS' || post.verdict !== 'PASS') {
    return {status: 'BLOCKED', reason: 'VERITAS_PHASE_MISMATCH'};
  }
  return {status: 'VERIFIED', workId, requestId, productionAccepted: false};
}

export function verifyReceiptCustody({append, readback, workId, tenantId, evidenceSha256} = {}) {
  if (!append || append.status !== 'PASS' || !same(append.receiptId, readback?.receiptId) ||
      !same(append.workId, workId) || !same(readback?.workId, workId) ||
      !same(append.tenantId, tenantId) || !same(readback?.tenantId, tenantId) ||
      !same(append.evidenceSha256, evidenceSha256) ||
      !same(readback?.evidenceSha256, evidenceSha256)) {
    return {status: 'UNCERTAIN_EXECUTION_CUSTODY', retryAllowed: false,
      reason: 'RECEIPT_READBACK_CORRELATION_MISMATCH'};
  }
  return {status: 'RECEIPT_CUSTODY_VERIFIED', receiptId: append.receiptId,
    workId, tenantId, productionAccepted: false};
}

export function verifyLearningAdmission({admission, deliveryAcknowledgment, workId} = {}) {
  if (!admission || admission.status !== 'PASS' || !same(admission.workId, workId) ||
      !same(admission.requestId, workId)) {
    return {status: 'PENDING_ADMISSION', retryAllowed: false,
      reason: 'LEARNING_ADMISSION_UNAVAILABLE'};
  }
  if (deliveryAcknowledgment && deliveryAcknowledgment.status === 'PASS' &&
      !same(deliveryAcknowledgment.workId, workId)) {
    return {status: 'BLOCKED', reason: 'LEARNING_ACKNOWLEDGMENT_MISMATCH'};
  }
  return {status: 'LEARNING_ADMITTED', eventId: admission.eventId, workId,
    deliveryAcknowledgment: deliveryAcknowledgment?.status ?? 'NOT_PRESENT',
    productionAccepted: false};
}

export function recoveryDecision({stage, evidence = {}, now = Date.now()} = {}) {
  if (!INTERRUPTION_STAGES.includes(stage)) fail('LCE_RECOVERY_STAGE_INVALID');
  if (evidence.uncertain === true || evidence.committed === true && evidence.verified !== true) {
    return {status: 'UNCERTAIN_EXECUTION_CUSTODY', retryAllowed: false,
      reason: 'PROTECTED_RECONCILIATION_REQUIRED', stage};
  }
  if (evidence.completed === true) return {status: 'ALREADY_COMPLETED', retryAllowed: false, stage};
  if (stage === 'BEFORE_DISPATCH' || stage === 'AFTER_RESERVATION') {
    return {status: 'SAFE_CANCEL', retryAllowed: true, stage};
  }
  if (evidence.fenceStale === true || evidence.expired === true) {
    return {status: 'SAFE_CANCEL', retryAllowed: false, stage};
  }
  if (evidence.verified === true) return {status: 'SAFE_CONTINUE', retryAllowed: false, stage};
  return {status: 'UNCERTAIN_EXECUTION_CUSTODY', retryAllowed: false,
    reason: 'PROTECTED_RECONCILIATION_REQUIRED', stage};
}
