/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.RUNTIME_AUTH_ADAPTER.TEST.V1
WHAT: Validate the Runtime compliance-card consumer adapter and fail-closed behavior.
WHY: Health endpoints and status stubs must not count as canonical-host or authorization.
WHO: Creator-authorized LeeWay engineering; synthetic fetch is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-runtime-authorization-adapter.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic responses never qualify production authorization.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntimeAuthorizationAdapter, missingCardFields,
  CARD_FIELDS} from '../../contracts/lce-runtime-authorization-adapter.mjs';

const card = () => Object.fromEntries(CARD_FIELDS.map(f => [f, 'test-' + f.toLowerCase()]));
const binding = () => ({requestId: 'req-1', sourceObjectId: 'test-source',
  channelObjectId: 'test-channel', capability: 'leeway.gpu.software.compute'});
const json = body => ({status: 200, json: async () => body});

test('incomplete compliance cards are rejected before any request', () => {
  const partial = card(); delete partial.agentId;
  assert.deepEqual(missingCardFields(partial), ['agentId']);
  assert.throws(() => createRuntimeAuthorizationAdapter({baseUrl: 'http://127.0.0.1:4011', card: partial}),
    /LCE_COMPLIANCE_CARD_INCOMPLETE_agentId/);
});

test('canonical-host verification validates request and response correlation', async () => {
  const calls = [];
  const adapter = createRuntimeAuthorizationAdapter({baseUrl: 'http://127.0.0.1:4011', card: card(),
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return json({status: 'PASS', valid: true, card: {
        sourceObjectId: 'test-source', channelObjectId: 'test-channel'}});
    }});
  const result = await adapter.verifyCanonicalHost(binding());
  assert.equal(result.status, 'PASS');
  assert.equal(calls[0].url, 'http://127.0.0.1:4011/runtime/validate-object-chain');
  assert.equal(JSON.parse(calls[0].options.body).leewayComplianceCard.agentId, 'test-agentid');
  assert.equal(result.productionAccepted, false);
});

test('runtime authorization requires the emitted receipt hash', async () => {
  const adapter = createRuntimeAuthorizationAdapter({baseUrl: 'http://127.0.0.1:4011', card: card(),
    fetchImpl: async () => json({status: 'AUTHORIZED_PENDING_VERIFICATION',
      receiptHash: 'a'.repeat(64), receiptPath: '/receipts/test.json'})});
  const result = await adapter.runtimeAuthorize(binding());
  assert.equal(result.status, 'AUTHORIZED_PENDING_VERIFICATION');
  assert.equal(result.receiptHash, 'a'.repeat(64));
  assert.equal(result.productionAccepted, false);
});

test('blocked responses and mismatched correlation stay fail-closed', async () => {
  const blocked = createRuntimeAuthorizationAdapter({baseUrl: 'http://127.0.0.1:4011', card: card(),
    fetchImpl: async () => ({status: 428, json: async () => ({status: 'LEEWAY_EXECUTION_BLOCKED',
      errors: ['MISSING_AGENTID']})})});
  assert.equal((await blocked.verifyCanonicalHost(binding())).status, 'BLOCKED');
  assert.equal((await blocked.runtimeAuthorize(binding())).status, 'BLOCKED');

  const mismatch = createRuntimeAuthorizationAdapter({baseUrl: 'http://127.0.0.1:4011', card: card(),
    fetchImpl: async () => json({status: 'PASS', valid: true, card: {
      sourceObjectId: 'other', channelObjectId: 'test-channel'}})});
  assert.equal((await mismatch.verifyCanonicalHost(binding())).status, 'BLOCKED');
});
