/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.CARD_ISSUANCE_REQUEST.TEST.V1
WHAT: Validate scoped compliance-card request preparation and issued-card scope checks.
WHY: Prevent self-issuance and unauthorized widening of action/channel scope.
WHO: Creator-authorized LeeWay engineering; synthetic manifest is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-compliance-card-request.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; no card or authority is created.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCardIssuanceRequest, validateIssuedCard} from '../../contracts/lce-compliance-card-request.mjs';

const manifest = {
  rootObjectId: 'LACF.ROOT.001.LEEWAY_AGENTIC_COMMUNICATIONS_FABRIC',
  failurePolicy: 'FAIL_CLOSED_NO_ACTION_WITHOUT_COMPLETE_CARD_AND_VERIFICATION',
  actionTypes: ['provider.verify', 'runtime.packet', 'tool.execution'],
  channels: {'LACF.CHANNEL.007.LEEWAY_GOVERNANCE': {
    governancePolicy: 'LEEWAY_L2_GOVERNANCE_ADMISSION_POLICY',
    telemetryKey: 'L8.LEEWAY.GOVERNANCE.PULSE', verificationMode: 'SIGNATURE_REQUIRED'}}
};
const ownerCard = request => ({
  agentId: 'owner-agent', taskId: 'owner-task', reason: 'owner-approved LCE verification',
  proofCommand: 'owner-proof', receiptPath: 'receipts/lce/card.json',
  sourceObjectId: 'LACF.UI.003.LEEWAY_FABRIC_OPERATIONS_CONSOLE', riskLevel: 'LOW',
  action: request.action, rootObjectId: request.rootObjectId,
  channelObjectId: request.channelObjectId, governancePolicy: request.governancePolicy,
  telemetryKey: request.telemetryKey, verificationMode: request.verificationMode,
  failureMode: request.failureMode
});

test('prepares canonical scope without creating a card', () => {
  const request = prepareCardIssuanceRequest({manifest, operation: 'verifyCanonicalHost'});
  assert.equal(request.status, 'AWAITING_OWNER_ISSUANCE');
  assert.equal(request.action, 'provider.verify');
  assert.equal(request.telemetryKey, 'L8.LEEWAY.GOVERNANCE.PULSE');
  assert.equal(request.verificationMode, 'SIGNATURE_REQUIRED');
  assert.ok(request.ownerSuppliedFields.includes('agentId'));
  assert.ok(!('agentId' in request));
});

test('runtimeAuthorize request uses its registered action', () => {
  const request = prepareCardIssuanceRequest({manifest, operation: 'runtimeAuthorize'});
  assert.equal(request.action, 'runtime.packet');
});

test('issued card must carry owner fields and exact scope', () => {
  const request = prepareCardIssuanceRequest({manifest, operation: 'verifyCanonicalHost'});
  const valid = validateIssuedCard({card: ownerCard(request), manifest, request});
  assert.equal(valid.status, 'ISSUED_CARD_SCOPE_VALID');
  const missing = ownerCard(request); delete missing.agentId;
  assert.throws(() => validateIssuedCard({card: missing, manifest, request}),
    /LCE_ISSUED_CARD_MISSING_agentId/);
  const widened = ownerCard(request); widened.action = 'tool.execution';
  assert.throws(() => validateIssuedCard({card: widened, manifest, request}),
    /LCE_ISSUED_CARD_SCOPE_MISMATCH_action/);
});

test('unknown operations and channels fail closed', () => {
  assert.throws(() => prepareCardIssuanceRequest({manifest, operation: 'veritasPre'}),
    /LCE_CARD_ACTION_NOT_REGISTERED/);
  assert.throws(() => prepareCardIssuanceRequest({manifest, operation: 'verifyCanonicalHost',
    channelObjectId: 'LACF.CHANNEL.999'}), /LCE_CARD_CHANNEL_NOT_REGISTERED/);
});
