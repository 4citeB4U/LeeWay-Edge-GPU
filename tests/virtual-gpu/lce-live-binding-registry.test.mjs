/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.LIVE_BINDING_REGISTRY.TEST.V1
WHAT: Verify live binding promotion requires authenticated functional round-trip.
WHY: Prevent health endpoints and source tests from being counted as live providers.
WHO: Creator-authorized LeeWay engineering; synthetic providers are TEST_ONLY.
WHERE: tests/virtual-gpu/lce-live-binding-registry.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic providers never qualify production.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyLiveBindings} from '../../contracts/lce-live-binding-registry.mjs';
import {REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';

const provider = (overrides = {}) => ({
  providerId: 'lce-provider-test', revision: 'rev-1', authScheme: 'TEST_ED25519',
  authenticate: async () => ({scope: 'test'}),
  request: async () => ({status: 'PASS'}),
  validate: async reply => reply.status === 'PASS',
  ...overrides
});

test('no providers yields 0/17 with explicit NOT_BOUND reasons', async () => {
  const report = await verifyLiveBindings({});
  assert.equal(report.total, 17);
  assert.equal(report.liveCount, 0);
  assert.ok(report.results.every(item => item.status === 'NOT_BOUND'));
  assert.equal(report.healthEndpointsAreNotBindings, true);
});

test('authenticated functional round-trip promotes exactly one operation', async () => {
  const report = await verifyLiveBindings({
    providers: {[REQUIRED_HOST_OPERATIONS[0]]: provider()}
  });
  assert.equal(report.liveCount, 1);
  assert.equal(report.liveOperations[0], REQUIRED_HOST_OPERATIONS[0]);
  assert.equal(report.results[0].status, 'LIVE_BOUND');
  assert.equal(report.results[0].productionAccepted, false);
  assert.ok(report.results.slice(1).every(item => item.status === 'NOT_BOUND'));
});

test('health-only, unauthenticated and invalid-response providers stay blocked', async () => {
  const noAuth = await verifyLiveBindings({providers: {
    [REQUIRED_HOST_OPERATIONS[0]]: provider({authenticate: async () => null})}});
  assert.equal(noAuth.liveCount, 0);
  assert.equal(noAuth.results[0].reason, 'AUTHENTICATION_NOT_ESTABLISHED');

  const badReply = await verifyLiveBindings({providers: {
    [REQUIRED_HOST_OPERATIONS[0]]: provider({request: async () => ({status: 'PASS'}) ,
      validate: async () => false})}});
  assert.equal(badReply.liveCount, 0);
  assert.equal(badReply.results[0].reason, 'RESPONSE_VALIDATION_FAILED');

  const incomplete = await verifyLiveBindings({providers: {
    [REQUIRED_HOST_OPERATIONS[0]]: {providerId: 'health-only', revision: 'r1'}}});
  assert.equal(incomplete.results[0].reason, 'PROVIDER_INTERFACE_INCOMPLETE');
});
