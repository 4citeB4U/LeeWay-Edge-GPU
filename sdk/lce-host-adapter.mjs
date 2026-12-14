/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.HOST_ADAPTER
TAG: LEEWAY.LCE.HOST_ADAPTER.V1
WHAT: Bind the canonical 17-operation host contract to Runtime-supplied authoritative providers.
WHY: Restore the missing protected LCE adapter without a competing authority or fixture issuer.
WHO: Creator-authorized LeeWay engineering; Runtime owns host composition and authentication.
WHERE: sdk/lce-host-adapter.mjs
WHEN: 2026-12-13.
HOW: Fail-closed binding, result-schema guards, request correlation, no silent provider substitution.
LICENSE: MIT
ASSURANCE: Adapter wiring only; production authority requires Runtime owner enrollment.
*/
import {createHash} from 'node:crypto';
import {
  SOFTWARE_CAPABILITY,
  REQUIRED_HOST_OPERATIONS,
  createGovernedSoftwareCompute
} from '../core/governed-software-compute.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const HEX = /^[a-f0-9]{64}$/;
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const sha = value => createHash('sha256').update(value).digest('hex');

/**
 * Construct the adapter from an authenticated Runtime host object.
 * Providers are supplied by Runtime, never by task data or this module.
 */
export function createLceHostAdapter({
  host,
  instanceId,
  providerOrigins = Object.freeze({}),
  trustRootIds = Object.freeze([])
} = {}) {
  if (!/^LCE-[A-Z0-9-]{1,64}$/.test(instanceId ?? '')) fail('LCE_INSTANCE_ID_INVALID');
  if (!host || typeof host !== 'object' || Array.isArray(host)) fail('LCE_RUNTIME_HOST_INVALID');
  if (!Array.isArray(trustRootIds) || trustRootIds.some(id => !ID.test(id))) {
    fail('LCE_TRUST_ROOT_IDS_INVALID');
  }

  const missing = REQUIRED_HOST_OPERATIONS.filter(key => typeof host[key] !== 'function');
  if (missing.length) fail(`LCE_HOST_BINDING_MISSING_${missing[0]}`);

  const callLedger = [];
  const guarded = {};
  for (const key of REQUIRED_HOST_OPERATIONS) {
    guarded[key] = async binding => {
      const started = process.hrtime.bigint();
      const reply = await host[key](binding);
      if (!reply || typeof reply !== 'object') fail(`LCE_OPERATION_REPLY_INVALID_${key}`);
      if (reply.requestId !== undefined && reply.requestId !== binding.requestId) {
        fail(`LCE_OPERATION_CORRELATION_INVALID_${key}`);
      }
      const canonical = JSON.stringify(reply, Object.keys(reply).sort());
      callLedger.push(Object.freeze({
        operation: key,
        requestId: binding.requestId,
        replySha256: sha(canonical),
        elapsedNanoseconds: Number(process.hrtime.bigint() - started),
        providerOrigin: providerOrigins[key] ?? 'RUNTIME_SUPPLIED_UNLABELLED'
      }));
      return reply;
    };
  }

  const consumer = createGovernedSoftwareCompute(guarded);
  return Object.freeze({
    schema: 'leeway.lce.host-adapter.v1',
    capability: SOFTWARE_CAPABILITY,
    instanceId,
    operations: Object.freeze([...REQUIRED_HOST_OPERATIONS]),
    trustRootIds: Object.freeze([...trustRootIds]),
    execute: (request, options) => consumer.execute(request, options),
    health: () => Object.freeze({
      status: 'LCE_ADAPTER_BOUND_FAIL_CLOSED',
      instanceId,
      operationCount: REQUIRED_HOST_OPERATIONS.length,
      callCount: callLedger.length,
      productionAccepted: false
    }),
    callLedger: () => Object.freeze(callLedger.map(entry => ({...entry})))
  });
}

/** Resolve provider bindings from Runtime-supplied modules; absent providers fail closed. */
export function resolveProviderBindings(providers = {}) {
  const bindings = {};
  const missing = [];
  for (const key of REQUIRED_HOST_OPERATIONS) {
    const value = providers[key];
    if (typeof value !== 'function') { missing.push(key); continue; }
    bindings[key] = value;
  }
  return Object.freeze({complete: missing.length === 0, bindings, missing: Object.freeze(missing)});
}
