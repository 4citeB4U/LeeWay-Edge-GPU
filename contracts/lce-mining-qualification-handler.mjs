/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.QUALIFICATION_HANDLER
TAG: LEEWAY.LCE.SHA256D_QUALIFICATION_HANDLER.V2_RESOURCE_CUSTODY
WHAT: Governed SHA-256d mining dispatch with immediate resource custody and concurrency-safe fencing.
WHY: A leased resource must never outlive the admission that acquired it; duplicate work must not execute twice.
WHO: Creator-authorized LeeWay engineering; Runtime owns host authentication.
WHERE: contracts/lce-mining-qualification-handler.mjs
WHEN: 2026-12-14.
HOW: Reserve identity/fence before the first await, protect leases immediately, recheck cancellation at dispatch.
LICENSE: MIT
ASSURANCE: Contract implementation; production acceptance requires genuine providers and Veritas.
*/
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {REQUIRED_HOST_OPERATIONS, SOFTWARE_CAPABILITY} from '../core/governed-software-compute.mjs';
import {sha256d, headerWithNonce} from '../mining/sha256d.mjs';

export const MINING_WORK_ORDER_SCHEMA = 'leeway.lce.mining-work-order.v1';
export const MINING_HANDLER_ID = 'leeway.lce.mining.qualification.v1';
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const HEX160 = /^[a-fA-F0-9]{160}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const abortError = code => Object.assign(new Error(code), {code});
const sha = value => createHash('sha256').update(value).digest('hex');
const SUPERVISOR_OPS = ['register', 'authorize', 'checkpoint'];
const WORKPLANE_OPS = ['submit', 'readback', 'cancel'];
const GOVERNOR_OPS = ['admit', 'release'];
const FIELDS = ['schema', 'workId', 'requestId', 'workerId', 'headerHex', 'startNonce',
  'iterations', 'ownerGrantId', 'fencingToken', 'leaseTtlMs', 'sourceSha256'];

function bind(name, host, ops) {
  if (!host || typeof host !== 'object') fail(`LCE_MINING_${name}_HOST_INVALID`);
  const missing = ops.filter(key => typeof host[key] !== 'function');
  if (missing.length) fail(`LCE_MINING_${name}_BINDING_MISSING_${missing[0]}`);
  return Object.freeze(Object.fromEntries(ops.map(key => [key, host[key].bind(host)])));
}

function validateOrder(order) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) fail('LCE_MINING_ORDER_INVALID');
  if (Object.keys(order).sort().join('|') !== [...FIELDS].sort().join('|')) {
    fail('LCE_MINING_ORDER_FIELDS_INVALID');
  }
  if (order.schema !== MINING_WORK_ORDER_SCHEMA) fail('LCE_MINING_ORDER_SCHEMA_INVALID');
  for (const key of ['workId', 'requestId', 'workerId', 'ownerGrantId']) {
    if (!ID.test(order[key])) fail(`LCE_MINING_ORDER_ID_INVALID_${key}`);
  }
  if (!HEX160.test(order.headerHex)) fail('LCE_MINING_HEADER_80_BYTES_REQUIRED');
  if (!Number.isSafeInteger(order.startNonce) || order.startNonce < 0 || order.startNonce > 0xffffffff) {
    fail('LCE_MINING_NONCE_UINT32_REQUIRED');
  }
  if (!Number.isSafeInteger(order.iterations) || order.iterations < 1 || order.iterations > 1_000_000) {
    fail('LCE_MINING_ITERATION_LIMIT_INVALID');
  }
  if (order.startNonce + order.iterations - 1 > 0xffffffff) fail('LCE_MINING_NONCE_ALLOCATION_OVERFLOW');
  if (!HEX64.test(order.sourceSha256)) fail('LCE_MINING_SOURCE_PIN_INVALID');
  if (!Number.isSafeInteger(order.fencingToken) || order.fencingToken < 1) fail('LCE_MINING_FENCING_INVALID');
  if (!Number.isSafeInteger(order.leaseTtlMs) || order.leaseTtlMs < 1) fail('LCE_MINING_LEASE_INVALID');
  return order;
}

const runBatch = ({headerHex, startNonce, iterations, signal, timeoutMs}) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError('LCE_MINING_CANCELLED_DURING_EXECUTION'));
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      return reject(abortError('LCE_MINING_DEADLINE_INVALID'));
    }
    const workerPath = fileURLToPath(new URL('../mining/sha256d-worker.mjs', import.meta.url));
    const worker = new Worker(workerPath, {workerData: {headerHex, startNonce, iterations}});
    let settled = false;
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
      worker.terminate().catch(() => {});
    };
    const onAbort = () => finish(reject, abortError('LCE_MINING_CANCELLED_DURING_EXECUTION'));
    signal?.addEventListener('abort', onAbort, {once: true});
    timer = setTimeout(() => finish(reject, abortError('LCE_MINING_DEADLINE_EXCEEDED')), timeoutMs);
    worker.once('message', message => finish(resolve, message));
    worker.once('error', error => finish(reject, error));
    worker.once('exit', code => {
      if (!settled && code !== 0) finish(reject, abortError(`LCE_MINING_WORKER_EXIT:${code}`));
    });
    if (signal?.aborted) onAbort();
  });

export function createLceMiningQualificationHandler({host, supervisor, workplane, resourceGovernor, adapter} = {}) {
  const missing = REQUIRED_HOST_OPERATIONS.filter(key => typeof host?.[key] !== 'function');
  if (missing.length) fail(`LCE_MINING_HOST_BINDING_MISSING_${missing[0]}`);
  if (adapter && adapter.operations?.length !== REQUIRED_HOST_OPERATIONS.length) fail('LCE_MINING_ADAPTER_MISMATCH');
  const ops = Object.freeze(Object.fromEntries(
    REQUIRED_HOST_OPERATIONS.map(key => [key, host[key].bind(host)])));
  const sup = bind('SUPERVISOR', supervisor, SUPERVISOR_OPS);
  const plane = bind('WORKPLANE', workplane, WORKPLANE_OPS);
  const gov = bind('GOVERNOR', resourceGovernor, GOVERNOR_OPS);
  const seen = new Set();
  const inFlight = new Set();
  let highestFence = 0;
  let registered = false;

  const descriptor = Object.freeze({
    schema: 'leeway.lce.mining-handler-descriptor.v1',
    handlerId: MINING_HANDLER_ID,
    workOrderSchema: MINING_WORK_ORDER_SCHEMA,
    capability: SOFTWARE_CAPABILITY,
    workload: 'SHA-256d',
    operations: REQUIRED_HOST_OPERATIONS,
    idempotency: 'WORK_ID',
    fencing: 'MONOTONIC',
    headerBytes: 80,
    nonceFieldOffset: 76,
    evaluationCountIsExact: true,
    checksum: sha(JSON.stringify({handlerId: MINING_HANDLER_ID, workload: 'SHA-256d'}))
  });

  async function register() {
    const reply = await sup.register(descriptor);
    if (!reply || reply.status !== 'PASS' || reply.handlerId !== MINING_HANDLER_ID) {
      fail('LCE_MINING_HANDLER_REGISTRATION_REJECTED');
    }
    registered = true;
    return descriptor;
  }

  async function handle(order, options = {}) {
    if (!registered) fail('LCE_MINING_HANDLER_NOT_REGISTERED');
    const wo = validateOrder(order);
    if (seen.has(wo.workId)) return Object.freeze({status: 'REPLAYED', workId: wo.workId});
    if (inFlight.has(wo.workId)) fail('LCE_MINING_WORK_IN_FLIGHT');
    if (wo.fencingToken <= highestFence) fail('LCE_MINING_FENCING_TOKEN_STALE');
    if (options.signal?.aborted) fail('LCE_MINING_CANCELLED');

    // Reserve work identity and advance the fence before the first async boundary.
    inFlight.add(wo.workId);
    highestFence = wo.fencingToken;

    const binding = Object.freeze({requestId: wo.requestId, workId: wo.workId,
      workerId: wo.workerId, sourceSha256: wo.sourceSha256,
      workload: 'SHA-256d', externalGpuProvider: false});
    let resourceLease = null;
    let ldwmdLease = null;
    let thrownError = null;
    let custody = 'PENDING';

    try {
      const pin = await ops.verifyCanonicalHost({...binding, capability: SOFTWARE_CAPABILITY});
      if (pin?.status !== 'PASS' || pin.sourceSha256 !== wo.sourceSha256 ||
          pin.requestId !== wo.requestId) fail('LCE_MINING_SOURCE_UNQUALIFIED');
      const auth = await sup.authorize({...wo, handlerId: MINING_HANDLER_ID});
      if (auth?.status !== 'PASS' || auth.requestId !== wo.requestId ||
          auth.ownerGrantId !== wo.ownerGrantId) fail('LCE_MINING_WORK_ORDER_UNAUTHORIZED');
      if (options.signal?.aborted) fail('LCE_MINING_CANCELLED_AFTER_AUTHORIZATION');

      const runtime = await ops.runtimeAuthorize(binding);
      if (runtime?.status !== 'PASS' || runtime.requestId !== wo.requestId) {
        fail('LCE_MINING_RUNTIME_GRANT_UNVERIFIED');
      }
      const formula = await ops.formulaEvaluate({...binding, runtime, evaluationCount: wo.iterations});
      if (formula?.status !== 'PASS' || formula.requestId !== wo.requestId) {
        fail('LCE_MINING_FORMULA_DECISION_UNVERIFIED');
      }
      const replay = await ops.formulaReplayVerify({...binding, runtime, formula});
      if (replay?.status !== 'PASS') fail('LCE_MINING_FORMULA_REPLAY_UNVERIFIED');
      const pre = await ops.veritasPre({...binding, runtime, formula, replay});
      if (pre?.status !== 'PASS') fail('LCE_MINING_VERITAS_PRE_UNVERIFIED');
      const preProof = await ops.veritasVerify({...binding, phase: 'PRE', receipt: pre});
      if (preProof?.status !== 'PASS') fail('LCE_MINING_VERITAS_PRE_SIGNATURE_UNVERIFIED');

      // Cleanup responsibility begins with acquisition, not with completion.
      resourceLease = await gov.admit({workId: wo.workId, requestId: wo.requestId,
        workerId: wo.workerId, iterations: wo.iterations, leaseTtlMs: wo.leaseTtlMs,
        fencingToken: wo.fencingToken});
      if (resourceLease?.status !== 'PASS' || resourceLease.workId !== wo.workId) {
        resourceLease = null;
        fail('LCE_MINING_RESOURCE_ADMISSION_DENIED');
      }
      if (options.signal?.aborted) fail('LCE_MINING_CANCELLED_AFTER_ADMISSION');

      ldwmdLease = await ops.ldwmdAcquire({...binding, lease: resourceLease,
        evaluationCount: wo.iterations});
      if (ldwmdLease?.status !== 'PASS' || ldwmdLease.requestId !== wo.requestId) {
        ldwmdLease = null;
        fail('LCE_MINING_LDWMD_ACQUIRE_UNVERIFIED');
      }
      const lv = await ops.ldwmdVerify({...binding, lease: ldwmdLease});
      if (lv?.status !== 'PASS') fail('LCE_MINING_LDWMD_VERIFY_UNVERIFIED');
      const submitted = await plane.submit({workId: wo.workId, requestId: wo.requestId,
        descriptor, lease: ldwmdLease});
      if (submitted?.status !== 'ACCEPTED' || submitted.workId !== wo.workId) {
        fail('LCE_MINING_WORKPLANE_SUBMISSION_REJECTED');
      }
      if (options.signal?.aborted) fail('LCE_MINING_CANCELLED_BEFORE_DISPATCH');

      const batch = await runBatch({headerHex: wo.headerHex, startNonce: wo.startNonce,
        iterations: wo.iterations, signal: options.signal,
        timeoutMs: options.timeoutMs ?? wo.leaseTtlMs});
      if (options.signal?.aborted) fail('LCE_MINING_CANCELLED_AFTER_EXECUTION');
      if (batch.hashes !== wo.iterations) fail('LCE_MINING_EVALUATION_COUNT_MISMATCH');
      const finalNonce = wo.startNonce + wo.iterations - 1;
      const expected = sha256d(headerWithNonce(wo.headerHex, finalNonce)).toString('hex');
      if (batch.lastDigestHex !== expected) fail('LCE_MINING_DIGEST_MISMATCH');
      const resultSha256 = sha(Buffer.from(batch.lastDigestHex, 'hex'));
      const hashesPerSecond = batch.hashes / (batch.elapsedNanoseconds / 1e9);

      const independent = await ops.outputVerify({...binding, lastDigestHex: batch.lastDigestHex,
        resultSha256, hashes: batch.hashes, elapsedNanoseconds: batch.elapsedNanoseconds});
      if (independent?.status !== 'PASS' || independent.resultSha256 !== resultSha256) {
        fail('LCE_MINING_INDEPENDENT_OUTPUT_UNVERIFIED');
      }
      if (options.signal?.aborted) fail('LCE_MINING_CANCELLED_BEFORE_PERSISTENCE');
      const stored = await ops.continuumStore({...binding, lastDigestHex: batch.lastDigestHex,
        resultSha256});
      const readback = await ops.continuumReadback({...binding, stored});
      if (readback?.resultSha256 !== resultSha256) fail('LCE_MINING_CONTINUUM_READBACK_MISMATCH');
      const post = await ops.veritasPost({...binding, runtime, formula, replay, pre,
        independent, stored, resultSha256});
      const postProof = await ops.veritasVerify({...binding, phase: 'POST', receipt: post,
        resultSha256});
      if (postProof?.status !== 'PASS') fail('LCE_MINING_VERITAS_POST_SIGNATURE_UNVERIFIED');
      const receipt = await ops.receiptAppend({...binding, post, resultSha256,
        continuumRecordId: stored.recordId});
      const ledgerReadback = await ops.receiptReadback({...binding, receipt, resultSha256});
      if (ledgerReadback?.status !== 'PASS') fail('LCE_MINING_RECEIPT_READBACK_UNVERIFIED');
      const learning = await ops.learningAdmit({...binding, receipt, ledgerReadback, resultSha256});
      const learned = await ops.learningReadback({...binding, learning, receipt, resultSha256});
      if (learned?.status !== 'PASS') fail('LCE_MINING_LEARNING_READBACK_UNVERIFIED');

      const checkpoint = await sup.checkpoint({workId: wo.workId, requestId: wo.requestId,
        resultSha256, fencingToken: wo.fencingToken});
      const planeReadback = await plane.readback({workId: wo.workId, checkpoint});
      if (planeReadback?.resultSha256 !== resultSha256) {
        fail('LCE_MINING_WORKPLANE_READBACK_MISMATCH');
      }
      custody = 'VERIFIED';
      seen.add(wo.workId);
      return Object.freeze({
        status: 'GOVERNED_SHA256D_QUALIFICATION_PASS', workId: wo.workId, requestId: wo.requestId,
        workerId: wo.workerId, workload: 'SHA-256d', headerBytes: 80, startNonce: wo.startNonce,
        finalNonce, iterations: wo.iterations, hashes: batch.hashes,
        elapsedNanoseconds: batch.elapsedNanoseconds, hashesPerSecond,
        measuredPetahashesPerSecond: hashesPerSecond / 1e15,
        lastDigestHex: batch.lastDigestHex, resultSha256,
        receiptId: receipt.receiptId, learningEventId: learning.eventId,
        custody, productionAccepted: false
      });
    } catch (error) {
      custody = 'UNCERTAIN_OR_CANCELLED';
      thrownError = new Error(error.code ?? 'LCE_MINING_FAILED');
      thrownError.code = error.code ?? 'LCE_MINING_FAILED';
      thrownError.custody = custody;
      try {
        await plane.cancel({workId: wo.workId, reason: thrownError.code, custody});
      } catch { /* preserve the primary failure */ }
      throw thrownError;
    } finally {
      inFlight.delete(wo.workId);
      const releaseErrors = [];
      // Each release is independent: failure of one cannot prevent the other.
      if (ldwmdLease) {
        try {
          const released = await ops.ldwmdRelease({...binding, lease: ldwmdLease});
          if (!released || released.status !== 'PASS' ||
              released.leaseId !== ldwmdLease.leaseId || released.activeBytes !== 0) {
            releaseErrors.push('LCE_MINING_LDWMD_RELEASE_UNVERIFIED');
          }
        } catch (error) {
          releaseErrors.push(error.code ?? 'LCE_MINING_LDWMD_RELEASE_FAILED');
        }
      }
      if (resourceLease) {
        try {
          const released = await gov.release({lease: resourceLease});
          if (!released || released.status !== 'PASS') {
            releaseErrors.push('LCE_MINING_RESOURCE_RELEASE_UNVERIFIED');
          }
        } catch (error) {
          releaseErrors.push(error.code ?? 'LCE_MINING_RESOURCE_RELEASE_FAILED');
        }
      }
      if (releaseErrors.length) {
        if (thrownError) {
          thrownError.unresolvedRelease = releaseErrors;
          thrownError.custody = 'UNRESOLVED_RESOURCE_CUSTODY';
        } else {
          const error = new Error(releaseErrors[0]);
          error.code = releaseErrors[0];
          error.unresolvedRelease = releaseErrors;
          error.custody = 'UNRESOLVED_RESOURCE_CUSTODY';
          throw error;
        }
      }
    }
  }

  return Object.freeze({schema: 'leeway.lce.mining-qualification-handler.v1',
    handlerId: MINING_HANDLER_ID, descriptor, register, handle,
    state: () => Object.freeze({registered, completedWorkIds: [...seen],
      inFlightWorkIds: [...inFlight], highestFence})});
}
