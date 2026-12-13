/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.LIVE_BINDING_REGISTRY
TAG: LEEWAY.LCE.LIVE_BINDING_REGISTRY.V1
WHAT: Promote LCE operations to LIVE only after an authenticated functional round-trip.
WHY: Registry BOUND_PASS, health endpoints and source tests are not live provider bindings.
WHO: Creator-authorized LeeWay engineering; Runtime supplies genuine provider configurations.
WHERE: contracts/lce-live-binding-registry.mjs
WHEN: 2026-12-13.
HOW: Explicit provider config per operation, authenticated request, exact response validation.
LICENSE: MIT
ASSURANCE: Registry helper only; no provider, signature or authority is created here.
*/
import {REQUIRED_HOST_OPERATIONS} from '../core/governed-software-compute.mjs';

const fail = code => { const e = new Error(code); e.code = code; throw e; };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

/**
 * providers[operation] = {
 *   providerId, revision, authScheme, authenticate(): credential,
 *   request(input, credential): response, validate(response, input): boolean
 * }
 */
export async function verifyLiveBindings({providers = {}, input = {}, now = new Date()} = {}) {
  if (!Array.isArray(REQUIRED_HOST_OPERATIONS) || REQUIRED_HOST_OPERATIONS.length !== 17) {
    fail('LCE_CANONICAL_OPERATION_SET_INVALID');
  }
  const results = [];
  for (const operation of REQUIRED_HOST_OPERATIONS) {
    const provider = providers[operation];
    if (!provider) {
      results.push({operation, status: 'NOT_BOUND', reason: 'NO_AUTHENTICATED_PROVIDER'});
      continue;
    }
    if (!ID.test(provider.providerId ?? '') || !ID.test(provider.revision ?? '')) {
      results.push({operation, status: 'BLOCKED', reason: 'PROVIDER_IDENTITY_INVALID'});
      continue;
    }
    if (typeof provider.authenticate !== 'function' || typeof provider.request !== 'function' ||
        typeof provider.validate !== 'function') {
      results.push({operation, status: 'BLOCKED', reason: 'PROVIDER_INTERFACE_INCOMPLETE',
        providerId: provider.providerId});
      continue;
    }
    try {
      const credential = await provider.authenticate();
      if (!credential) { results.push({operation, status: 'BLOCKED',
        reason: 'AUTHENTICATION_NOT_ESTABLISHED', providerId: provider.providerId}); continue; }
      const response = await provider.request(input, credential);
      const valid = await provider.validate(response, input);
      if (valid !== true) { results.push({operation, status: 'BLOCKED',
        reason: 'RESPONSE_VALIDATION_FAILED', providerId: provider.providerId}); continue; }
      results.push({operation, status: 'LIVE_BOUND', providerId: provider.providerId,
        revision: provider.revision, authScheme: provider.authScheme ?? null,
        verifiedAt: now.toISOString(), productionAccepted: false});
    } catch (error) {
      results.push({operation, status: 'BLOCKED', providerId: provider.providerId,
        reason: error.code ?? 'PROVIDER_ROUNDTRIP_FAILED'});
    }
  }
  const live = results.filter(item => item.status === 'LIVE_BOUND');
  return Object.freeze({
    schema: 'leeway.lce.live-binding-report.v1',
    total: REQUIRED_HOST_OPERATIONS.length,
    liveCount: live.length,
    liveOperations: Object.freeze(live.map(item => item.operation)),
    results: Object.freeze(results),
    healthEndpointsAreNotBindings: true,
    productionAccepted: false
  });
}
