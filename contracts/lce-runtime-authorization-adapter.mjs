/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.RUNTIME_AUTHORIZATION_CONSUMER
TAG: LEEWAY.LCE.RUNTIME_AUTH_ADAPTER.V1
WHAT: Consumer bindings for verifyCanonicalHost and runtimeAuthorize via original Runtime routes.
WHY: Runtime control-plane health is not authorization; both mutating routes fail closed on cards.
WHO: Creator-authorized LeeWay engineering; Runtime/owner issues the compliance card.
WHERE: contracts/lce-runtime-authorization-adapter.mjs
WHEN: 2026-12-13.
HOW: Exact request schema, response correlation, no local card or receipt invention.
LICENSE: MIT
ASSURANCE: Consumer adapter only; card, authority and receipts belong to Runtime owner.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
export const CARD_FIELDS = Object.freeze([
  'agentId', 'taskId', 'action', 'reason', 'rootObjectId', 'channelObjectId',
  'sourceObjectId', 'governancePolicy', 'telemetryKey', 'verificationMode',
  'proofCommand', 'receiptPath', 'riskLevel', 'failureMode'
]);

export function missingCardFields(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) return [...CARD_FIELDS];
  return CARD_FIELDS.filter(field => {
    const value = card[field];
    return typeof value !== 'string' || !value.trim();
  });
}

export function createRuntimeAuthorizationAdapter({baseUrl, card, fetchImpl = fetch} = {}) {
  if (typeof baseUrl !== 'string' || !/^https?:\/\/127\.0\.0\.1:\d+$/.test(baseUrl)) {
    fail('LCE_RUNTIME_ENDPOINT_INVALID');
  }
  const missing = missingCardFields(card);
  if (missing.length) fail(`LCE_COMPLIANCE_CARD_INCOMPLETE_${missing[0]}`);

  async function post(route, binding) {
    const response = await fetchImpl(`${baseUrl}${route}`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({leewayComplianceCard: card, binding})
    });
    let body;
    try { body = await response.json(); } catch { fail('LCE_RUNTIME_RESPONSE_INVALID'); }
    return {httpStatus: response.status, body};
  }

  async function verifyCanonicalHost(binding) {
    const {httpStatus, body} = await post('/runtime/validate-object-chain', binding);
    if (httpStatus !== 200 || body?.status !== 'PASS' || body.valid !== true ||
        body.card?.sourceObjectId !== binding.sourceObjectId ||
        body.card?.channelObjectId !== binding.channelObjectId) {
      return {status: 'BLOCKED', reason: body?.status ?? 'RUNTIME_VERIFICATION_REJECTED',
        errors: body?.errors ?? [], productionAccepted: false};
    }
    return {status: 'PASS', requestId: binding.requestId,
      sourceObjectId: body.card.sourceObjectId, productionAccepted: false};
  }

  async function runtimeAuthorize(binding) {
    const {httpStatus, body} = await post('/runtime/authorize-action', binding);
    if (httpStatus !== 200 || body?.status !== 'AUTHORIZED_PENDING_VERIFICATION' ||
        typeof body.receiptHash !== 'string' || !/^[a-f0-9]{64}$/i.test(body.receiptHash) ||
        typeof body.receiptPath !== 'string' || !body.receiptPath) {
      return {status: 'BLOCKED', reason: body?.status ?? 'RUNTIME_AUTHORIZATION_REJECTED',
        errors: body?.errors ?? [], productionAccepted: false};
    }
    return {status: 'AUTHORIZED_PENDING_VERIFICATION', requestId: binding.requestId,
      receiptHash: body.receiptHash, receiptPath: body.receiptPath,
      productionAccepted: false};
  }

  return Object.freeze({schema: 'leeway.lce.runtime-auth-adapter.v1',
    baseUrl, operations: Object.freeze(['verifyCanonicalHost', 'runtimeAuthorize']),
    verifyCanonicalHost, runtimeAuthorize});
}
