/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.NATIVE.SHA256D
TAG: LEEWAY.LCE.SHA256D.NODE_WORKER.V1
WHAT: Bind the existing bounded native SHA256d executable to a Node worker.
WHY: Keep native dispatch request-bound, finite and independently checked.
AUTHORITY: Candidate worker adapter; no Formula, Runtime or Veritas authority.
*/
import { parentPort } from 'node:worker_threads';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const execute = promisify(execFile);
const MAX_BATCH = 4096;
const headerHex = value => typeof value === 'string' && /^[a-fA-F0-9]{160}$/.test(value);
const safeUint32 = value => Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff;
const fail = (code, error = code) => ({ kind: 'result', value: { error, code } });

async function executeBatch(task) {
  const batchStartedNs = process.hrtime.bigint();
  const { headerHex: header, startNonce, count } = task ?? {};
  if (!headerHex(header) || !safeUint32(startNonce) || !Number.isSafeInteger(count) ||
      count < 1 || count > MAX_BATCH || startNonce + count > 0x100000000) {
    throw Object.assign(new Error('SHA256D_TASK_INVALID'), { code: 'SHA256D_TASK_INVALID' });
  }
  const binary = process.env.LEEWAY_LCE_SHA256D_BINARY;
  if (typeof binary !== 'string' || !path.isAbsolute(binary)) {
    throw Object.assign(new Error('SHA256D_NATIVE_BINARY_UNBOUND'), { code: 'SHA256D_NATIVE_BINARY_UNBOUND' });
  }
  await access(binary);
  const nativeStartedNs = process.hrtime.bigint();
  const { stdout } = await execute(binary, [header, String(startNonce), String(count)], {
    timeout: 30000,
    maxBuffer: count * 64 + 1024,
    windowsHide: true
  });
  const nativeEndedNs = process.hrtime.bigint();
  let native;
  try { native = JSON.parse(stdout); } catch { throw Object.assign(new Error('SHA256D_NATIVE_RESPONSE_INVALID'), { code: 'SHA256D_NATIVE_RESPONSE_INVALID' }); }
  if (native?.startNonce !== startNonce || native?.count !== count ||
      typeof native?.digestsHex !== 'string' || native.digestsHex.length !== count * 64 ||
      !/^[a-f0-9]+$/.test(native.digestsHex)) {
    throw Object.assign(new Error('SHA256D_NATIVE_RESPONSE_INVALID'), { code: 'SHA256D_NATIVE_RESPONSE_INVALID' });
  }
  // LEEWAY.P1200.REFERENCE.PREFIX.REUSE
  // Complete digest verification remains mandatory.

  const referenceStartedNs = process.hrtime.bigint();
  const headerBytes = Buffer.from(header, 'hex');

  const prefix = createHash('sha256')
    .update(headerBytes.subarray(0, 76));

  const nonceBytes = Buffer.alloc(4);

  for (let index = 0; index < count; index++) {
    nonceBytes.writeUInt32LE(startNonce + index, 0);

    const firstDigest = prefix.copy()
      .update(nonceBytes)
      .digest();

    const expected = createHash('sha256')
      .update(firstDigest)
      .digest('hex');
    if (native.digestsHex.slice(index * 64, (index + 1) * 64) !== expected) {
      throw Object.assign(new Error('SHA256D_NATIVE_REFERENCE_MISMATCH'), { code: 'SHA256D_NATIVE_REFERENCE_MISMATCH' });
    }
  }
  return Object.freeze({
    schema: 'leeway.lce.sha256d.native-batch.v1',
    startNonce, count, digestsHex: native.digestsHex,
    nativeBinary: path.basename(binary), referenceVerified: true,
    referenceMetrics: Object.freeze({
      verifiedDigests: count,
      elapsedNanoseconds: (
        process.hrtime.bigint() - referenceStartedNs
      ).toString(),
      method: 'SHA256_PREFIX_STATE_REUSE',
      independentlyQualified: false
    }),
    performanceMetrics: Object.freeze({
      schema: 'leeway.lce.measured-batch.v1',

      completedUniqueEvaluations: String(count),

      nativeInvocationElapsedNs: (
        nativeEndedNs - nativeStartedNs
      ).toString(),

      verifiedBatchElapsedNs: (
        process.hrtime.bigint() - batchStartedNs
      ).toString(),

      measurementScope: 'BOUNDED_VERIFIED_BATCH',

      physicalGpuUsed: false,

      independentVeritasVerified: false
    }),
    externalGpuProvider: false
  });
}

if (!parentPort) throw new Error('SHA256D_WORKER_PORT_REQUIRED');
parentPort.on('message', async task => {
  const startedAt = Number(process.hrtime.bigint()) / 1e6;
  try {
    const value = await executeBatch(task);
    parentPort.postMessage({ kind: 'result', value, timing: { startedAt, endedAt: Number(process.hrtime.bigint()) / 1e6 } });
  } catch (error) {
    parentPort.postMessage(fail(error?.code || 'SHA256D_NATIVE_EXECUTION_FAILED', error?.message));
  }
});
