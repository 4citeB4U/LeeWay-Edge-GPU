/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.CONTINUUM_BINDING
TAG: LEEWAY.LCE.CONTINUUM_BINDING.V1
WHAT: Bind LCE continuumStore/continuumReadback to the existing canonical Continuum provider.
WHY: Complete operations 12-13 consumer-side without replacing the approved storage authority.
WHO: Creator-authorized LeeWay engineering; Continuum owner supplies the authenticated provider.
WHERE: contracts/lce-continuum-binding.mjs
WHEN: 2026-12-13.
HOW: Explicit view, owner context, exact SHA-256 readback, storage-receipt correlation, fail closed.
LICENSE: MIT
ASSURANCE: Binding implementation; live operation requires the genuine owner-bound provider.
*/
import {createHash} from 'node:crypto';
import {canonicalEvidenceBytes} from './leeway-canonical-evidence.mjs';

const fail = code => { const e = new Error(code); e.code = code; throw e; };
const HEX = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const REQUIRED = ['ingestInteraction', 'getContent', 'getReceipt', 'inspect', 'counts'];

export function createLceContinuumBinding({provider, context, viewId} = {}) {
  const missing = REQUIRED.filter(key => typeof provider?.[key] !== 'function');
  if (missing.length) fail(`LCE_CONTINUUM_PROVIDER_MISSING_${missing[0]}`);
  if (!context || typeof context !== 'object') fail('LCE_CONTINUUM_OWNER_CONTEXT_REQUIRED');
  if (!ID.test(viewId ?? '') || viewId === 'all') fail('LCE_CONTINUUM_VIEW_REQUIRED');

  async function store({requestId, tenant, workId, resultSha256, evidence}) {
    if (!ID.test(requestId ?? '') || !ID.test(tenant ?? '') || !ID.test(workId ?? '')) {
      fail('LCE_CONTINUUM_IDENTITY_INVALID');
    }
    if (!HEX.test(resultSha256 ?? '')) fail('LCE_CONTINUUM_RESULT_PIN_INVALID');
    if (!evidence || typeof evidence !== 'object') fail('LCE_CONTINUUM_EVIDENCE_INVALID');
    const bytes = canonicalEvidenceBytes(evidence);
    const contentSha256 = sha(bytes);
    if (contentSha256 !== resultSha256) fail('LCE_CONTINUUM_CONTENT_PIN_MISMATCH');
    const written = await provider.ingestInteraction({
      requestId, viewId, collection: 'lce.qualification',
      kind: 'sha256d-result', title: `LCE ${workId}`,
      mimeType: 'application/json', bytes, contentSha256,
      tenant, workId, source: {kind: 'LCE_SHA256D_QUALIFICATION', tenant, workId}
    }, context);
    if (!written?.recordId || !ID.test(written.recordId)) fail('LCE_CONTINUUM_STORE_REJECTED');
    const receipt = await provider.getReceipt(written.receiptId ?? written.recordId, context);
    if (!receipt || receipt.recordId !== written.recordId) fail('LCE_CONTINUUM_STORAGE_RECEIPT_MISMATCH');
    return Object.freeze({recordId: written.recordId, receiptId: receipt.receiptId ?? receipt.receipt_id,
      contentSha256, idempotentReplay: written.idempotentReplay === true,
      tenant, workId, requestId, productionAccepted: false});
  }

  async function readback({recordId, tenant, expectedSha256}) {
    if (!ID.test(recordId ?? '') || !ID.test(tenant ?? '')) fail('LCE_CONTINUUM_READBACK_IDENTITY_INVALID');
    if (!HEX.test(expectedSha256 ?? '')) fail('LCE_CONTINUUM_READBACK_PIN_INVALID');
    const content = await provider.getContent(recordId, context);
    if (!content?.bytes || !content?.record) fail('LCE_CONTINUUM_RECORD_NOT_FOUND');
    if (content.record.tenant !== tenant) fail('LCE_CONTINUUM_TENANT_MISMATCH');
    const observed = sha(Buffer.isBuffer(content.bytes) ? content.bytes : Buffer.from(content.bytes));
    if (observed !== expectedSha256 || content.record.contentSha256 !== expectedSha256) {
      fail('LCE_CONTINUUM_READBACK_HASH_MISMATCH');
    }
    const receipt = await provider.getReceipt(content.record.receiptId, context);
    if (!receipt || receipt.recordId !== recordId) fail('LCE_CONTINUUM_RECEIPT_CORRELATION_MISMATCH');
    return Object.freeze({status: 'PASS', recordId, receiptId: receipt.receiptId ?? receipt.receipt_id,
      contentSha256: observed, tenant, bytes: content.bytes, productionAccepted: false});
  }

  return Object.freeze({
    schema: 'leeway.lce.continuum-binding.v1',
    operations: Object.freeze(['continuumStore', 'continuumReadback']),
    viewId, store, readback,
    health: () => Object.freeze({status: 'LCE_CONTINUUM_BINDING_READY', viewId,
      providerOperations: REQUIRED.length, productionAccepted: false})
  });
}
