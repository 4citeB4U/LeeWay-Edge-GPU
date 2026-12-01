import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P100_DIRECT_REVENUE_POLICY, assertP100DirectRevenueActionAllowed,
  createP100DirectRevenueReadiness
} from '../../mining/p100-direct-revenue-policy.mjs';

test('direct-revenue policy keeps pools and settlement candidates unconnected', () => {
  const result = createP100DirectRevenueReadiness();
  assert.equal(P100_DIRECT_REVENUE_POLICY.executionAuthority, 'LEEWAY_LCE_ONLY');
  assert.equal(result.braiins.connectionState, 'NOT_CONNECTED');
  assert.equal(result.unmineable.qualificationState, 'NOT_AUTHORIZED');
  assert.equal(result.kraken.settlementState, 'WITHHELD');
  assert.equal(result.lceMiningAdapter, 'NOT_IMPLEMENTED_NO_NATIVE_SHA256D_EXPORT_INSPECTED');
  assert.equal(result.policy.plaintextStratumV1Allowed, false);
  assert.equal(result.policy.automatedSaleAuthorized, false);
  assert.equal(result.policy.withdrawalAuthorized, false);
});

test('only narrow read actions are available and external effects fail closed', () => {
  assert.equal(assertP100DirectRevenueActionAllowed({
    actor: 'TREASURY_WATCHER', action: 'READ_TREASURY_STATUS'
  }), true);
  for (const action of ['CONNECT_POOL', 'SUBMIT_SHARE', 'SET_PAYOUT_ADDRESS', 'SELL_ASSET', 'WITHDRAW']) {
    assert.throws(
      () => assertP100DirectRevenueActionAllowed({actor: 'CREATOR', action}),
      new RegExp(`P100_DIRECT_REVENUE_ACTION_WITHHELD:CREATOR:${action}`)
    );
  }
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
