import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P100_FINANCIAL_POLICY, createP100FinancialReadiness
} from '../../mining/p100-financial-monitoring.mjs';

test('financial readiness carries no credentials and grants no financial action', () => {
  const result = createP100FinancialReadiness();
  assert.equal(P100_FINANCIAL_POLICY.newCommitmentLimitUsd, 0);
  assert.equal(result.policy.purchasesAuthorized, false);
  assert.equal(result.policy.transfersAuthorized, false);
  assert.equal(result.policy.miningActivationAuthorized, false);
  assert.equal(result.foundry.monitoringState, 'NOT_CONFIGURED');
  assert.equal(result.coinbase.settlementState, 'WITHHELD');
});

test('credential-like and unknown provider fields fail closed', () => {
  assert.throws(
    () => createP100FinancialReadiness({foundry: {apiKey: 'not-accepted'}}),
    /P100_FINANCIAL_FIELD_PROHIBITED:foundry:apiKey/
  );
  assert.throws(
    () => createP100FinancialReadiness({coinbase: {privateKey: 'not-accepted'}}),
    /P100_FINANCIAL_FIELD_PROHIBITED:coinbase:privateKey/
  );
});
