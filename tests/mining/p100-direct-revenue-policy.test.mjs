import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P100_DIRECT_REVENUE_POLICY, assertP100DirectRevenueActionAllowed,
  createP100DirectRevenueReadiness, createP100PromotionRequest
} from '../../mining/p100-direct-revenue-policy.mjs';

test('direct-revenue policy keeps pools and settlement candidates unconnected', () => {
  const result = createP100DirectRevenueReadiness();
  assert.equal(P100_DIRECT_REVENUE_POLICY.executionAuthority, 'LEEWAY_LCE_ONLY');
  assert.equal(result.braiins.connectionState, 'NOT_CONNECTED');
  assert.equal(result.unmineable.qualificationState, 'NOT_AUTHORIZED');
  assert.equal(result.kraken.settlementState, 'WITHHELD');
  assert.equal(result.lceMiningAdapter, 'NOT_IMPLEMENTED_NO_NATIVE_SHA256D_EXPORT_INSPECTED');
  assert.equal(result.policy.plaintextStratumV1Allowed, false);
  assert.equal(result.policy.currentExternalActionState, 'WITHHELD_PENDING_PROMOTION');
  assert.equal(result.promotionPath.status, 'AVAILABLE_NOT_EXECUTED');
});

test('only narrow reads work until a scoped grant and independent verification promote an action', async () => {
  assert.equal(await assertP100DirectRevenueActionAllowed({
    actor: 'TREASURY_WATCHER', action: 'READ_TREASURY_STATUS'
  }), true);
  const grant = {
    schema: 'leeway.mining.p100.creator-action-grant.v1',
    grantId: 'grant-p100-share-0001',
    creatorAuthorizationId: 'creator-p100-authorization-0001',
    action: 'SUBMIT_SHARE',
    expiresAt: '2030-01-01T00:00:00.000Z'
  };
  const evidence = Object.fromEntries([
    'lceExecutionEvidenceId', 'formulaDecisionId', 'runtimeAuthorizationId',
    'veritasPreReceiptId', 'veritasPostReceiptId', 'receiptReadbackId',
    'learningReadbackId'
  ].map(field => [field, `${field}-0001`]));
  const promotionRequest = createP100PromotionRequest({
    actor: 'MINING_WORKER', action: 'SUBMIT_SHARE', creatorGrant: grant, evidence
  });
  assert.equal(promotionRequest.status, 'P100_PROMOTION_READY_FOR_INDEPENDENT_RUNTIME_VERIFICATION');
  await assert.rejects(
    assertP100DirectRevenueActionAllowed({
      actor: 'MINING_WORKER', action: 'SUBMIT_SHARE', promotionRequest
    }),
    /P100_INDEPENDENT_PROMOTION_VERIFIER_REQUIRED/
  );
  assert.equal(await assertP100DirectRevenueActionAllowed({
    actor: 'MINING_WORKER', action: 'SUBMIT_SHARE', promotionRequest,
    verifyPromotion: async request => ({accepted: request === promotionRequest})
  }), true);
});

test('expired and unbound promotion grants fail closed', () => {
  assert.throws(() => createP100PromotionRequest({
    actor: 'MINING_GATEWAY', action: 'CONNECT_POOL',
    creatorGrant: {schema: 'wrong', action: 'CONNECT_POOL'}, evidence: {}
  }), /P100_PROMOTION_GRANT_BINDING_INVALID/);
});

test('credential-like and unknown provider fields fail closed', () => {
  assert.throws(
    () => createP100DirectRevenueReadiness({kraken: {apiSecret: 'never-accepted'}}),
    /P100_DIRECT_REVENUE_FIELD_PROHIBITED:kraken:apiSecret/
  );
  assert.throws(
    () => createP100DirectRevenueReadiness({braiins: {workerPassword: 'never-accepted'}}),
    /P100_DIRECT_REVENUE_FIELD_PROHIBITED:braiins:workerPassword/
  );
});
