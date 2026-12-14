/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.TESTS
TAG: LEEWAY.LCE.RUNTIME_BINDING_BRIDGE.TEST.V1
WHAT: Validate canonical Runtime provider registry binding and signed-envelope translation.
WHY: Prove internal host-injection registration works without an HTTP route or fabricated provider.
WHO: Creator-authorized LeeWay engineering; synthetic registry is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-runtime-binding-bridge.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic entries never qualify production providers.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

import {REQUIRED_HOST_OPERATIONS} from '../../core/governed-software-compute.mjs';
import {bindCanonicalProviders, createHostInjectedSupervisor,
  translateMiningWorkOrder} from '../../contracts/lce-runtime-binding-bridge.mjs';

const registry = status => ({providers: Object.fromEntries(
  REQUIRED_HOST_OPERATIONS.map((op, i) => ['lce-provider-' + i, {
    providerId: 'lce-provider-' + i, status, capability: 'leeway.' + op,
    contracts: ['leeway.' + op], implementationPath: 'runtime/providers/' + op + '.mjs',
    entryPath: 'runtime/providers/' + op + '-entry.mjs',
    assuranceClass: 'TEST_ONLY', lastReceipt: {requestId: 'r-' + i}
  }]))});
const mapping = () => Object.fromEntries(REQUIRED_HOST_OPERATIONS.map((op, i) =>
  [op, 'lce-provider-' + i]));
const order = () => ({requestId: 'req-1', workId: 'work-1', workerId: 'LEEWAY-MINER-001',
  headerHex: '00'.repeat(80), startNonce: 7, iterations: 16, sourceSha256: 'a'.repeat(64)});
const envelope = () => ({schema: 'leeway.c3.gpu-task-work-order.v1',
  body: {schema: 'leeway.c3.gpu-task-work-order-body.v1',
    requestId: 'req-1', workId: 'work-1', operation: 'LCE_SHA256D_EXECUTION'}});
const verifier = () => e => e.body.operation !== 'LCE_SHA256D_EXECUTION' ? {status: 'DENIED'} : ({
  status: 'PASS', verified: true, requestId: 'req-1', workId: 'work-1', nonce: 7,
  jobId: 'job-1', outcomeId: 'outcome-1', grantId: 'grant-1', grantSha256: 'b'.repeat(64),
  ownerConsentSha256: 'c'.repeat(64), workOrderSha256: 'd'.repeat(64),
  sourceManifestSha256: 'e'.repeat(64), veritasKeySpkiSha256: 'f'.repeat(64)});

test('canonical registry binds all 17 operations with BOUND_PASS providers', () => {
  const result = bindCanonicalProviders({registry: registry('BOUND_PASS'), mapping: mapping()});
  assert.equal(result.complete, true);
  assert.equal(result.boundCount, 17);
  assert.equal(result.missing.length, 0);
  assert.equal(result.bindings.verifyCanonicalHost.implementationPath,
    'runtime/providers/verifyCanonicalHost.mjs');
});

test('unbound or unmapped providers fail closed', () => {
  const unbound = bindCanonicalProviders({registry: registry('PENDING'), mapping: mapping()});
  assert.equal(unbound.complete, false);
  assert.equal(unbound.boundCount, 0);
  const partial = bindCanonicalProviders({registry: registry('BOUND_PASS'), mapping: {}});
  assert.equal(partial.missing.length, 17);
});

test('host-injected supervisor replaces any HTTP registration assumption', async () => {
  const calls = [];
  const supervisor = createHostInjectedSupervisor({
    register: async d => { calls.push('register'); return {status: 'PASS', handlerId: d.handlerId}; },
    authorize: async w => { calls.push('authorize'); return {status: 'PASS', requestId: w.requestId}; },
    checkpoint: async s => { calls.push('checkpoint'); return {status: 'PASS', ...s}; }
  });
  await supervisor.register({handlerId: 'h'});
  await supervisor.authorize({requestId: 'r'});
  await supervisor.checkpoint({resultSha256: 'x'});
  assert.deepEqual(calls, ['register', 'authorize', 'checkpoint']);
  assert.throws(() => createHostInjectedSupervisor({register: () => {}}),
    /LCE_HOST_INJECTED_SUPERVISOR_MISSING_authorize/);
});

test('mining work order translates onto the canonical signed envelope only after verification', () => {
  const translated = translateMiningWorkOrder({order: order(), envelope: envelope(),
    verifyEnvelope: verifier()});
  assert.equal(translated.schema, 'leeway.lce.canonical-mining-task.v1');
  assert.equal(translated.grantId, 'grant-1');
  assert.equal(translated.startNonce, 7);
  assert.equal(translated.productionAccepted, false);
  assert.throws(() => translateMiningWorkOrder({order: order(), envelope: {},
    verifyEnvelope: verifier()}), /LCE_CANONICAL_WORK_ORDER_SCHEMA_INVALID/);
  assert.throws(() => translateMiningWorkOrder({order: order(), envelope: envelope(),
    verifyEnvelope: () => ({status: 'PASS', verified: true, requestId: 'other'})}),
    /LCE_CANONICAL_WORK_ORDER_VERIFICATION_FAILED/);
  assert.throws(() => translateMiningWorkOrder({order: order(), envelope: envelope()}),
    /LCE_CANONICAL_ENVELOPE_VERIFIER_UNBOUND/);
});
