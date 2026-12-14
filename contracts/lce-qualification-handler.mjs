/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.QUALIFICATION_HANDLER
TAG: LEEWAY.LCE.QUALIFICATION_HANDLER.V2_REAL_ADAPTER
WHAT: Governed LCE qualification handler bound to the real canonical adapter result and call ledger.
WHY: Align worker evidence with the authority operations actually executed; no substitute result schema.
WHO: Creator-authorized LeeWay engineering; Supervisor/Workplane owners retain authority.
WHERE: contracts/lce-qualification-handler.mjs
WHEN: 2026-12-14.
HOW: Strict chain-result verification, exact invocation counts, pre-async reservation, cancellation rechecks.
LICENSE: MIT
ASSURANCE: Contract implementation; production registration requires owner authorization.
*/
import {createHash} from 'node:crypto';
import {recoveryDecision} from './lce-execution-lifecycle.mjs';

export const WORK_ORDER_SCHEMA = 'leeway.lce.work-order.v1';
export const HANDLER_ID = 'leeway.lce.qualification.v1';
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const HEX = /^[a-f0-9]{64}$/;
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const sha = value => createHash('sha256').update(value).digest('hex');
const CHAIN_RESULT_STATUS = 'FULL_CHAIN_CONSUMER_CHECKS_PASS';
// veritasVerify is legitimately invoked once for PRE and once for POST.
const EXPECTED_COUNTS = Object.freeze({veritasVerify: 2});

const SUPERVISOR_OPS = ['register', 'authorize', 'checkpoint'];
const WORKPLANE_OPS = ['submit', 'readback', 'cancel'];
const GOVERNOR_OPS = ['admit', 'release'];

function bindHost(name, host, ops) {
  if (!host || typeof host !== 'object') fail(`LCE_${name}_HOST_INVALID`);
  const missing = ops.filter(key => typeof host[key] !== 'function');
  if (missing.length) fail(`LCE_${name}_BINDING_MISSING_${missing[0]}`);
  return Object.freeze(Object.fromEntries(ops.map(key => [key, host[key].bind(host)])));
}

function validateWorkOrder(order) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) fail('LCE_WORK_ORDER_INVALID');
  const required = ['schema', 'workId', 'requestId', 'sourceSha256', 'size', 'A', 'B',
                    'ownerGrantId', 'fencingToken', 'leaseTtlMs'];
  const keys = Object.keys(order).sort().join('|');
  if (keys !== [...required].sort().join('|')) fail('LCE_WORK_ORDER_FIELDS_INVALID');
  if (order.schema !== WORK_ORDER_SCHEMA) fail('LCE_WORK_ORDER_SCHEMA_INVALID');
  for (const key of ['workId', 'requestId', 'ownerGrantId']) {
    if (!ID.test(order[key])) fail(`LCE_WORK_ORDER_ID_INVALID_${key}`);
  }
  if (!HEX.test(order.sourceSha256)) fail('LCE_WORK_ORDER_SOURCE_PIN_INVALID');
  if (!Number.isSafeInteger(order.size) || order.size < 1 || order.size > 2048) {
    fail('LCE_WORK_ORDER_SIZE_INVALID');
  }
  if (!Number.isSafeInteger(order.fencingToken) || order.fencingToken < 1) {
    fail('LCE_WORK_ORDER_FENCING_INVALID');
  }
  if (!Number.isSafeInteger(order.leaseTtlMs) || order.leaseTtlMs < 1) {
    fail('LCE_WORK_ORDER_LEASE_INVALID');
  }
  return order;
}

/**
 * Verify the REAL governed-software-compute result. No fabricated evidence field
 * is accepted: the 17 authority operations are proven by the adapter call ledger.
 */
function verifyChainResult(result, order, adapter) {
  if (!result || typeof result !== 'object' || result.status !== CHAIN_RESULT_STATUS ||
      result.requestId !== order.requestId || !HEX.test(result.resultSha256 ?? '') ||
      result.productionAccepted !== false ||
      result.independentProductionCertificate !== false ||
      result.externalGpuProvider !== false) {
    fail('LCE_WORKER_CHAIN_RESULT_INVALID');
  }
  if (!ID.test(result.receiptId ?? '') || !ID.test(result.learningEventId ?? '') ||
      !ID.test(result.continuumRecordId ?? '')) {
    fail('LCE_WORKER_CHAIN_EVIDENCE_ID_INVALID');
  }
  if (typeof adapter.callLedger !== 'function') fail('LCE_WORKER_CALL_LEDGER_UNAVAILABLE');
  const ledger = adapter.callLedger();
  if (!Array.isArray(ledger)) fail('LCE_WORKER_CALL_LEDGER_INVALID');
  const forRequest = ledger.filter(entry => entry && entry.requestId === order.requestId);
  const counts = new Map();
  for (const entry of forRequest) {
    if (!HEX.test(entry.replySha256 ?? '')) fail('LCE_WORKER_CHAIN_REPLY_HASH_INVALID');
    counts.set(entry.operation, (counts.get(entry.operation) ?? 0) + 1);
  }
  for (const operation of adapter.operations) {
    if (counts.get(operation) !== (EXPECTED_COUNTS[operation] ?? 1)) {
      fail(`LCE_WORKER_CHAIN_INVOCATION_INVALID_${operation}`);
    }
  }
  return Object.freeze({
    status: 'CHAIN_ATTESTED', workId: order.workId, requestId: order.requestId,
    resultSha256: result.resultSha256, inputSha256: result.inputSha256,
    continuumRecordId: result.continuumRecordId, receiptId: result.receiptId,
    learningEventId: result.learningEventId, backend: result.backend,
    externalGpuProvider: result.externalGpuProvider,
    operations: Object.freeze([...adapter.operations]),
    invocationLedger: Object.freeze(forRequest.map(entry => ({...entry})))
  });
}

export function createLceQualificationHandler({adapter, supervisor, workplane, resourceGovernor} = {}) {
  if (!adapter || typeof adapter.execute !== 'function' ||
      !Array.isArray(adapter.operations) || adapter.operations.length !== 17) {
    fail('LCE_ADAPTER_NOT_BOUND');
  }
  const sup = bindHost('SUPERVISOR', supervisor, SUPERVISOR_OPS);
  const plane = bindHost('WORKPLANE', workplane, WORKPLANE_OPS);
  const gov = bindHost('GOVERNOR', resourceGovernor, GOVERNOR_OPS);
  const seen = new Set();
  const inFlight = new Set();
  let highestFence = 0;
  let registration = null;

  const descriptor = Object.freeze({
    schema: 'leeway.lce.handler-descriptor.v1',
    handlerId: HANDLER_ID,
    capability: adapter.capability,
    instanceId: adapter.instanceId,
    workOrderSchema: WORK_ORDER_SCHEMA,
    operations: adapter.operations,
    resourcePolicy: 'ADMIT_BY_AVAILABLE_CAPACITY',
    idempotency: 'WORK_ID',
    fencing: 'MONOTONIC',
    leaseTtlFromWorkOrder: true,
    replayProtection: true,
    checksum: sha(JSON.stringify({handlerId: HANDLER_ID, instanceId: adapter.instanceId,
      operations: adapter.operations}))
  });

  async function register() {
    const reply = await sup.register(descriptor);
    if (!reply || reply.status !== 'PASS' || reply.handlerId !== HANDLER_ID) {
      fail('LCE_HANDLER_REGISTRATION_REJECTED');
    }
    registration = Object.freeze({...descriptor, registeredAt: reply.registeredAt ?? null});
    return registration;
  }

  async function handle(workOrder, options = {}) {
    if (!registration) fail('LCE_HANDLER_NOT_REGISTERED');
    const order = validateWorkOrder(workOrder);
    if (seen.has(order.workId)) return Object.freeze({status: 'REPLAYED', workId: order.workId});
    if (inFlight.has(order.workId)) fail('LCE_WORK_ORDER_IN_FLIGHT');
    if (order.fencingToken <= highestFence) fail('LCE_FENCING_TOKEN_STALE');
    if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED');

    // Reserve identity and advance the fence BEFORE the first await.
    inFlight.add(order.workId);
    highestFence = order.fencingToken;
    let lease = null;
    let thrownError = null;

    try {
      const auth = await sup.authorize({...order, handlerId: HANDLER_ID});
      if (!auth || auth.status !== 'PASS' || auth.requestId !== order.requestId ||
          auth.ownerGrantId !== order.ownerGrantId) fail('LCE_WORK_ORDER_UNAUTHORIZED');
      if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED_AFTER_AUTHORIZATION');

      lease = await gov.admit({workId: order.workId, requestId: order.requestId,
        size: order.size, leaseTtlMs: order.leaseTtlMs, fencingToken: order.fencingToken});
      if (!lease || lease.status !== 'PASS' || lease.workId !== order.workId) {
        fail('LCE_RESOURCE_ADMISSION_DENIED');
      }
      if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED_AFTER_ADMISSION');

      const submitted = await plane.submit({workId: order.workId, requestId: order.requestId,
        descriptor, lease});
      if (!submitted || submitted.status !== 'ACCEPTED' || submitted.workId !== order.workId) {
        fail('LCE_WORKPLANE_SUBMISSION_REJECTED');
      }
      if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED_BEFORE_DISPATCH');

      const result = await adapter.execute({requestId: order.requestId,
        sourceSha256: order.sourceSha256, size: order.size, A: order.A, B: order.B},
        {signal: options.signal, timeoutMs: options.timeoutMs ?? order.leaseTtlMs});
      if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED_AFTER_EXECUTION');
      const chain = verifyChainResult(result, order, adapter);

      const checkpoint = await sup.checkpoint({workId: order.workId, requestId: order.requestId,
        resultSha256: chain.resultSha256, fencingToken: order.fencingToken});
      const readback = await plane.readback({workId: order.workId, checkpoint});
      if (!readback || readback.status !== 'PASS' || readback.resultSha256 !== chain.resultSha256) {
        fail('LCE_WORKPLANE_READBACK_MISMATCH');
      }
      seen.add(order.workId);
      return Object.freeze({
        status: 'GOVERNED_EXECUTION_PASS', workId: order.workId,
        requestId: order.requestId, resultSha256: chain.resultSha256,
        receiptId: chain.receiptId, learningEventId: chain.learningEventId,
        learningState: chain.status, veritasState: chain.status,
        chainEvidence: chain, productionAccepted: false
      });
    } catch (error) {
      const recovery = recoveryDecision({stage: 'BEFORE_SUPERVISOR_COMPLETION',
        evidence: {uncertain: error.code === 'LCE_WORKER_UNCERTAIN_EXECUTION_CUSTODY'}});
      thrownError = new Error(error.code ?? 'LCE_EXECUTION_FAILED');
      thrownError.code = error.code ?? 'LCE_EXECUTION_FAILED';
      thrownError.recovery = recovery;
      try {
        await plane.cancel({workId: order.workId, reason: thrownError.code,
          recovery: recovery.status});
      } catch { /* preserve the primary failure */ }
      throw thrownError;
    } finally {
      inFlight.delete(order.workId);
      let released = false;
      try {
        if (lease) {
          const reply = await gov.release({lease});
          released = Boolean(reply && reply.status === 'PASS');
        }
      } catch { released = false; }
      if (!released && lease) {
        if (thrownError) thrownError.resourceCustody = 'UNRESOLVED_RELEASE';
        else fail('LCE_RESOURCE_RELEASE_UNVERIFIED');
      }
    }
  }

  return Object.freeze({
    schema: 'leeway.lce.qualification-handler.v1',
    handlerId: HANDLER_ID,
    descriptor,
    register,
    handle,
    state: () => Object.freeze({registered: Boolean(registration),
      completedWorkIds: [...seen], inFlightWorkIds: [...inFlight], highestFence})
  });
}
