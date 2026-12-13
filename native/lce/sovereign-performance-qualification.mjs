/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.SOVEREIGN.PERFORMANCE
TAG: LEEWAY.LCE.P1200.QUALIFICATION.V1
5WH:
WHAT = Measure five or more admitted LCE workers.
WHY = Require completed evaluations and measured timing.
WHO = Creator-directed outside engineering candidate.
WHERE = native/lce/sovereign-performance-qualification.mjs.
WHEN = Master Batch 04.16.
HOW = Existing governed dispatch and exact counters.
AUTHORITY = Candidate; does not grant runtime admission.
LICENSE = Existing repository terms.
*/

const NS_PER_SECOND = 1000000000n;
const HS_PER_PH = 1000000000000000n;

export const MINIMUM_PH = 1000;
export const TARGET_PH = 1200;

function positiveInteger(value, label) {
  const text = String(value);

  if (!/^[0-9]+$/.test(text)) {
    throw new Error(`${label}_INVALID`);
  }

  const n = BigInt(text);

  if (n <= 0n) {
    throw new Error(`${label}_NONPOSITIVE`);
  }

  return n;
}

export function calculateRate(
  completedEvaluations,
  elapsedNanoseconds
) {
  const count = positiveInteger(
    completedEvaluations,
    'COMPLETED_EVALUATIONS'
  );

  const elapsed = positiveInteger(
    elapsedNanoseconds,
    'ELAPSED_NANOSECONDS'
  );

  const numerator = count * NS_PER_SECOND;

  const hashesPerSecond =
    Number(numerator) / Number(elapsed);

  const petahashesPerSecond =
    hashesPerSecond / Number(HS_PER_PH);

  return {
    completedEvaluations: count.toString(),
    elapsedNanoseconds: elapsed.toString(),

    exactRateNumerator: numerator.toString(),
    exactRateDenominator: elapsed.toString(),

    hashesPerSecond,
    petahashesPerSecond,

    minimumReached:
      numerator >=
      1000n * HS_PER_PH * elapsed,

    targetReached:
      numerator >=
      1200n * HS_PER_PH * elapsed
  };
}

function validateWorkOrders(orders) {
  if (!Array.isArray(orders) || orders.length < 5) {
    throw new Error('FIVE_ADMITTED_WORK_ORDERS_REQUIRED');
  }

  const workers = new Set();
  const correlations = new Set();
  const ranges = [];

  for (const order of orders) {
    const {workerId, submission} = order;
    const {task, authorization, resource} =
      submission ?? {};

    if (
      typeof workerId !== 'string' ||
      !workerId ||
      workers.has(workerId)
    ) {
      throw new Error('DUPLICATE_WORKER_IDENTITY');
    }

    workers.add(workerId);

    if (
      !authorization?.correlationId ||
      correlations.has(authorization.correlationId)
    ) {
      throw new Error('INVALID_WORK_CORRELATION');
    }

    correlations.add(authorization.correlationId);

    if (
      task?.op !== 'SHA256D_BATCH' ||
      resource?.resourceClass !== 'CPU' ||
      resource?.logicalWorkers !== 1
    ) {
      throw new Error('GOVERNED_LCE_WORK_REQUIRED');
    }

    if (
      typeof task.headerHex !== 'string' ||
      !/^[a-fA-F0-9]{160}$/.test(task.headerHex) ||
      !Number.isSafeInteger(task.startNonce) ||
      !Number.isSafeInteger(task.count) ||
      task.startNonce < 0 ||
      task.count <= 0 ||
      task.startNonce + task.count > 0x100000000
    ) {
      throw new Error('INVALID_SHA256D_WORK_RANGE');
    }

    const headerIdentity =
      task.headerHex.slice(0,152).toLowerCase();

    const start = task.startNonce;
    const end = start + task.count;

    for (const range of ranges) {
      if (
        range.headerIdentity === headerIdentity &&
        start < range.end &&
        end > range.start
      ) {
        throw new Error('OVERLAPPING_WORK_REJECTED');
      }
    }

    ranges.push({headerIdentity,start,end});
  }
}

/*
 * Runtime integration entrypoint.
 *
 * dispatch must be supplied by the original owning,
 * authenticated C3/Runtime execution authority.
 *
 * The function does not establish or replace that
 * authority. Every submission remains independently
 * subject to original admission and resource leases.
 */

export async function qualifySovereignWorkers({
  orders,
  dispatch
}) {
  if (typeof dispatch !== 'function') {
    throw new Error('ORIGINAL_RUNTIME_DISPATCH_REQUIRED');
  }

  validateWorkOrders(orders);

  const commonStartNs = process.hrtime.bigint();

  const executions = await Promise.allSettled(
    orders.map(async order => {
      const submittedNs = process.hrtime.bigint();

      const result = await dispatch(order.submission);

      const returnedNs = process.hrtime.bigint();

      const output = result?.output;
      const task = order.submission.task;
      const metrics = output?.performanceMetrics;

      if (
        result?.state !== 'EXECUTED_UNVERIFIED' ||
        result.executed !== true ||
        result.correlationId !==
          order.submission.authorization.correlationId ||
        !result.leaseRef ||
        result.executionClass !== 'MEASURED_CPU_ONLY' ||
        result.physicalGpu !== 'NOT_EXECUTED' ||
        output?.externalGpuProvider !== false ||
        output?.referenceVerified !== true ||
        output.startNonce !== task.startNonce ||
        output.count !== task.count ||
        typeof output.digestsHex !== 'string' ||
        output.digestsHex.length !== task.count * 64 ||
        !/^[a-f0-9]+$/.test(output.digestsHex) ||
        metrics?.schema !== 'leeway.lce.measured-batch.v1' ||
        metrics.physicalGpuUsed !== false ||
        String(metrics.completedUniqueEvaluations) !==
          String(task.count)
      ) {
        throw new Error('ACTUAL_EXECUTION_EVIDENCE_REQUIRED');
      }

      const native = calculateRate(
        metrics.completedUniqueEvaluations,
        metrics.nativeInvocationElapsedNs
      );

      const verified = calculateRate(
        metrics.completedUniqueEvaluations,
        metrics.verifiedBatchElapsedNs
      );

      if (
        BigInt(native.elapsedNanoseconds) >
        BigInt(verified.elapsedNanoseconds)
      ) {
        throw new Error('INCONSISTENT_EXECUTION_TIMING');
      }

      const endToEnd = calculateRate(
        metrics.completedUniqueEvaluations,
        returnedNs - submittedNs
      );

      return {
        workerId: order.workerId,

        state: 'MEASURED_BOUNDED_UNVERIFIED',

        correlationId: result.correlationId,
        outputSha256: result.outputSha256,

        completedEvaluations:
          metrics.completedUniqueEvaluations,

        nativeInvocation: native,
        verifiedBatch: verified,
        governedEndToEnd: endToEnd,

        actualPHs: endToEnd.petahashesPerSecond,

        minimumPHs: MINIMUM_PH,
        targetPHs: TARGET_PH,

        minimumReached: endToEnd.minimumReached,
        targetReached: endToEnd.targetReached,

        independentVeritas: 'NOT_EXECUTED'
      };
    })
  );

  const commonElapsedNs =
    process.hrtime.bigint() - commonStartNs;

  const workers = executions.map((result,index) => {
    if (result.status === 'fulfilled') {
      return result.value;
    }

    return {
      workerId: orders[index].workerId,
      state: 'BLOCKED_OR_FAILED',
      actualPHs: null,

      reason:
        result.reason?.message ??
        'EXECUTION_EVIDENCE_UNAVAILABLE'
    };
  });

  const measured = workers.filter(
    worker =>
      worker.state === 'MEASURED_BOUNDED_UNVERIFIED'
  );

  const total = measured.reduce(
    (sum,worker) =>
      sum + BigInt(worker.completedEvaluations),
    0n
  );

  const combined =
    total > 0n
      ? calculateRate(total, commonElapsedNs)
      : null;

  // Use the same common interval for combined
  // throughput and individual contribution.

  for (const worker of measured) {
    worker.commonIntervalContribution =
      calculateRate(
        worker.completedEvaluations,
        commonElapsedNs
      );
  }

  return {
    schema: 'leeway.lce.performance-qualification.v1',

    requestedWorkers: orders.length,
    measuredWorkers: measured.length,

    completedEvaluations: total.toString(),

    commonElapsedNanoseconds:
      commonElapsedNs.toString(),

    workers,
    combined,

    concurrentDispatchRequested: true,

    simultaneousNativeExecutionVerified: false,

    boundedMinimumReached:
      measured.length === orders.length &&
      measured.every(worker =>
        worker.commonIntervalContribution.minimumReached
      ),

    boundedTargetReached:
      measured.length === orders.length &&
      measured.every(worker =>
        worker.commonIntervalContribution.targetReached
      ),

    sustained24HourOperationVerified: false,

    independentVeritas: 'NOT_EXECUTED',
    receiptAdmitted: false,

    productionAccepted: false
  };
}
