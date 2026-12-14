/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.QUALIFICATION_HANDLER
TAG: LEEWAY.LCE.QUALIFICATION_HANDLER.V1
WHAT: Governed LCE qualification handler for Runtime Supervisor and Persistent Workplane.
WHY: Make worker dispatch authenticated, fenced, leased, replay-safe and recoverable.
WHO: Creator-authorized LeeWay engineering; Supervisor/Workplane owners retain authority.
WHERE: contracts/lce-qualification-handler.mjs
WHEN: 2026-12-13.
HOW: Explicit host interfaces, fail-closed registration, idempotency keys and monotonic fencing.
LICENSE: MIT
ASSURANCE: Contract implementation; production registration requires owner authorization.
*/
import {createHash} from 'node:crypto';
import {verifyVeritasEvidence, verifyReceiptCustody, verifyLearningAdmission,
  recoveryDecision} from './lce-execution-lifecycle.mjs';

export const WORK_ORDER_SCHEMA = 'leeway.lce.work-order.v1';
export const HANDLER_ID = 'leeway.lce.qualification.v1';
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const HEX = /^[a-f0-9]{64}$/;
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const sha = value => createHash('sha256').update(value).digest('hex');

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

export function createLceQualificationHandler({adapter, supervisor, workplane, resourceGovernor} = {}) {
  if (!adapter || typeof adapter.execute !== 'function' ||
      !Array.isArray(adapter.operations) || adapter.operations.length !== 17) {
    fail('LCE_ADAPTER_NOT_BOUND');
  }
  const sup = bindHost('SUPERVISOR', supervisor, SUPERVISOR_OPS);
  const plane = bindHost('WORKPLANE', workplane, WORKPLANE_OPS);
  const gov = bindHost('GOVERNOR', resourceGovernor, GOVERNOR_OPS);
  const seen = new Set();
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
    if (order.fencingToken <= highestFence) fail('LCE_FENCING_TOKEN_STALE');
    if (options.signal?.aborted) fail('LCE_WORK_ORDER_CANCELLED');

    const auth = await sup.authorize({...order, handlerId: HANDLER_ID});
    if (!auth || auth.status !== 'PASS' || auth.requestId !== order.requestId ||
        auth.ownerGrantId !== order.ownerGrantId) fail('LCE_WORK_ORDER_UNAUTHORIZED');

    const lease = await gov.admit({workId: order.workId, requestId: order.requestId,
      size: order.size, leaseTtlMs: order.leaseTtlMs, fencingToken: order.fencingToken});
    if (!lease || lease.status !== 'PASS' || lease.workId !== order.workId) {
      fail('LCE_RESOURCE_ADMISSION_DENIED');
    }

    const submitted = await plane.submit({workId: order.workId, requestId: order.requestId,
      descriptor, lease});
    if (!submitted || submitted.status !== 'ACCEPTED' || submitted.workId !== order.workId) {
      await gov.release({lease});
      fail('LCE_WORKPLANE_SUBMISSION_REJECTED');
    }

    try {
      const result = await adapter.execute({requestId: order.requestId, sourceSha256: order.sourceSha256,
        size: order.size, A: order.A, B: order.B}, options);

      const veritas = verifyVeritasEvidence({pre: result.veritasPre, post: result.veritasPost,
        workId: order.workId, requestId: order.requestId});
      if (veritas.status !== 'VERIFIED') {
        fail(`LCE_WORKER_VERITAS_${veritas.reason}`);
      }
      const receipt = verifyReceiptCustody({append: result.receiptAppend,
        readback: result.receiptReadback, workId: order.workId,
        tenantId: result.tenantId, evidenceSha256: result.resultSha256});
      if (receipt.status !== 'RECEIPT_CUSTODY_VERIFIED') {
        fail(`LCE_WORKER_RECEIPT_${receipt.reason}`);
      }
      const learning = verifyLearningAdmission({admission: result.learningAdmission,
        deliveryAcknowledgment: result.learningDelivery, workId: order.workId});

      const checkpoint = await sup.checkpoint({workId: order.workId, requestId: order.requestId,
        resultSha256: result.resultSha256, fencingToken: order.fencingToken});
      const readback = await plane.readback({workId: order.workId, checkpoint});
      if (!readback || readback.status !== 'PASS' || readback.resultSha256 !== result.resultSha256) {
        fail('LCE_WORKPLANE_READBACK_MISMATCH');
      }
      seen.add(order.workId);
      highestFence = order.fencingToken;
      return Object.freeze({
        status: 'GOVERNED_EXECUTION_PASS', workId: order.workId,
        requestId: order.requestId, resultSha256: result.resultSha256,
        receiptId: receipt.receiptId, learningEventId: result.learningEventId,
        learningState: learning.status, veritasState: veritas.status,
        productionAccepted: false
      });
    } catch (error) {
      const recovery = recoveryDecision({stage: 'BEFORE_SUPERVISOR_COMPLETION',
        evidence: {uncertain: error.code === 'LCE_WORKER_RECEIPT_UNCERTAIN_EXECUTION_CUSTODY'}});
      await plane.cancel({workId: order.workId, reason: error.code ?? 'LCE_EXECUTION_FAILED',
        recovery: recovery.status});
      const wrapped = new Error(error.code ?? 'LCE_EXECUTION_FAILED');
      wrapped.code = error.code ?? 'LCE_EXECUTION_FAILED';
      wrapped.recovery = recovery;
      throw wrapped;
    } finally {
      const released = await gov.release({lease});
      if (!released || released.status !== 'PASS') fail('LCE_RESOURCE_RELEASE_UNVERIFIED');
    }
  }

  return Object.freeze({
    schema: 'leeway.lce.qualification-handler.v1',
    handlerId: HANDLER_ID,
    descriptor,
    register,
    handle,
    state: () => Object.freeze({registered: Boolean(registration),
      completedWorkIds: [...seen], highestFence})
  });
}
