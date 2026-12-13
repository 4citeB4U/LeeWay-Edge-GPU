/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.RUNTIME_BINDING
TAG: LEEWAY.LCE.RUNTIME_BINDING_BRIDGE.V1
WHAT: Bind 17 operations to the canonical Runtime provider registry and host-injected composition.
WHY: No HTTP registration route or new authority is needed; Runtime already owns these mechanisms.
WHO: Creator-authorized LeeWay engineering; Runtime provider owners retain authority.
WHERE: contracts/lce-runtime-binding-bridge.mjs
WHEN: 2026-12-13.
HOW: Verify BOUND_PASS registry entries, inject host composition, translate canonical signed envelopes.
LICENSE: MIT
ASSURANCE: Binding bridge only; genuine providers and signatures must come from their owners.
*/
import {REQUIRED_HOST_OPERATIONS} from '../core/governed-software-compute.mjs';

const fail = code => { const e = new Error(code); e.code = code; throw e; };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

/** Read the canonical Runtime provider registry shape without modifying it. */
export function readProviderRegistry(registry) {
  if (!registry || typeof registry !== 'object' || Array.isArray(registry) ||
      !registry.providers || typeof registry.providers !== 'object' || Array.isArray(registry.providers)) {
    fail('LCE_PROVIDER_REGISTRY_SCHEMA_INVALID');
  }
  return Object.freeze(registry.providers);
}

/**
 * Map each canonical operation to a genuine provider entry supplied by Runtime.
 * mapping: { operationName: providerId }. No fixture or implicit fallback.
 */
export function bindCanonicalProviders({registry, mapping = {}} = {}) {
  const providers = readProviderRegistry(registry);
  const bindings = {};
  const missing = [];
  for (const operation of REQUIRED_HOST_OPERATIONS) {
    const id = mapping[operation];
    if (!ID.test(id ?? '')) { missing.push(operation); continue; }
    const entry = providers[id];
    if (!entry || entry.status !== 'BOUND_PASS' || !Array.isArray(entry.contracts) ||
        entry.contracts.length === 0 || !entry.implementationPath) {
      missing.push(operation);
      continue;
    }
    bindings[operation] = Object.freeze({
      providerId: entry.providerId ?? id,
      capability: entry.capability ?? null,
      implementationPath: entry.implementationPath,
      entryPath: entry.entryPath ?? null,
      assuranceClass: entry.assuranceClass ?? null,
      lastReceipt: entry.lastReceipt ?? null
    });
  }
  return Object.freeze({complete: missing.length === 0, bindings: Object.freeze(bindings),
    missing: Object.freeze(missing), boundCount: Object.keys(bindings).length});
}

/** Wrap an injected Runtime composition as the supervisor interface (no HTTP route). */
export function createHostInjectedSupervisor({register, authorize, checkpoint} = {}) {
  for (const [name, fn] of Object.entries({register, authorize, checkpoint})) {
    if (typeof fn !== 'function') fail(`LCE_HOST_INJECTED_SUPERVISOR_MISSING_${name}`);
  }
  return Object.freeze({
    register: descriptor => register(descriptor),
    authorize: workOrder => authorize(workOrder),
    checkpoint: state => checkpoint(state)
  });
}

/**
 * Translate a governed SHA-256d work order onto the existing canonical signed envelope.
 * The canonical envelope remains authoritative; this function never issues or relaxes it.
 */
export function translateMiningWorkOrder({order, envelope, verifyEnvelope} = {}) {
  if (typeof verifyEnvelope !== 'function') fail('LCE_CANONICAL_ENVELOPE_VERIFIER_UNBOUND');
  if (!envelope || envelope.schema !== 'leeway.c3.gpu-task-work-order.v1' ||
      envelope.body?.schema !== 'leeway.c3.gpu-task-work-order-body.v1') {
    fail('LCE_CANONICAL_WORK_ORDER_SCHEMA_INVALID');
  }
  const verdict = verifyEnvelope(envelope);
  if (!verdict || verdict.status !== 'PASS' || verdict.verified !== true ||
      verdict.requestId !== order.requestId || verdict.workId !== order.workId ||
      verdict.nonce !== order.startNonce) {
    fail('LCE_CANONICAL_WORK_ORDER_VERIFICATION_FAILED');
  }
  return Object.freeze({
    schema: 'leeway.lce.canonical-mining-task.v1',
    requestId: order.requestId, workId: order.workId, workerId: order.workerId,
    jobId: verdict.jobId, outcomeId: verdict.outcomeId, grantId: verdict.grantId,
    grantSha256: verdict.grantSha256, ownerConsentSha256: verdict.ownerConsentSha256,
    workOrderSha256: verdict.workOrderSha256, sourceManifestSha256: verdict.sourceManifestSha256,
    veritasKeySpkiSha256: verdict.veritasKeySpkiSha256,
    headerHex: order.headerHex, startNonce: order.startNonce, iterations: order.iterations,
    sourceSha256: order.sourceSha256, canonicalEnvelope: envelope,
    productionAccepted: false
  });
}
