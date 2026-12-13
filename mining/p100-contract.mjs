/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.P100
TAG: LEEWAY.MINING.P100.CONTRACT.V2_ELASTIC
WHAT: Define configurable worker objectives and their resource-governed economic admission gate.
WHY: Preserve the P100 research target without imposing an arbitrary worker-count ceiling.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/p100-contract.mjs
WHEN: 2026-12-01; 2026-12-13 elastic admission repair.
HOW: Immutable defaults, lazy objective generation, resource-bound admission, fail-closed evidence checks.
LICENSE: MIT
*/

export const P100_TARGET = Object.freeze({
  divisionId: 'LEEWAY.MINING.DIVISION',
  projectId: 'LEEWAY.MINING.P100',
  algorithm: 'SHA-256d',
  executionArchitecture: 'LEEWAY_SOFTWARE_DEFINED_CPU_RAM',
  physicalGraphicsGpuAllowed: false,
  conventionalMiningHardwareProcurementAllowed: false,
  targetPetahashesPerSecond: 100,
  schedule: '24/7/365',
  workerCountPolicy: 'ELASTIC_RESOURCE_GOVERNED',
  architecturalWorkerCeiling: null,
  miners: Object.freeze(Array.from({length: 5}, (_, index) => Object.freeze({
    minerId: `LEEWAY-MINER-${String(index + 1).padStart(3, '0')}`,
    targetPetahashesPerSecond: 20
  })))
});

const finite = (value, minimum = 0) => Number.isFinite(value) && value >= minimum;
const evidenceId = value => typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value);

/**
 * Resolve a worker request against actually available capacity.
 * There is no fixed count ceiling; the only bound is admitted capacity.
 */
export function resolveWorkerRequest({
  workerCount = 5,
  availableCapacity = Infinity,
  targetPetahashesPerSecond = P100_TARGET.targetPetahashesPerSecond,
  idPrefix = 'LEEWAY-MINER'
} = {}) {
  if (!Number.isSafeInteger(workerCount) || workerCount < 1) {
    throw new Error('P100_WORKER_COUNT_INVALID');
  }
  if (!finite(targetPetahashesPerSecond) || targetPetahashesPerSecond === 0) {
    throw new Error('P100_TARGET_HASHRATE_INVALID');
  }
  if (availableCapacity !== Infinity &&
      (!Number.isSafeInteger(availableCapacity) || availableCapacity < 1)) {
    throw new Error('P100_AVAILABLE_CAPACITY_INVALID');
  }
  const admittedWorkerCount = Math.min(workerCount, availableCapacity);
  return Object.freeze({
    requestedWorkerCount: workerCount,
    admittedWorkerCount,
    availableCapacity,
    resourceLimited: admittedWorkerCount < workerCount,
    targetPetahashesPerSecond,
    perWorkerTargetPetahashesPerSecond: targetPetahashesPerSecond / admittedWorkerCount,
    idPrefix
  });
}

/** Build an objective inventory for any admitted worker count. */
export function buildWorkerTargets(options = {}) {
  const plan = resolveWorkerRequest(options);
  return Object.freeze(Array.from(
    {length: plan.admittedWorkerCount},
    (_, index) => Object.freeze({
      minerId: `${plan.idPrefix}-${String(index + 1).padStart(3, '0')}`,
      targetPetahashesPerSecond: plan.perWorkerTargetPetahashesPerSecond
    })
  ));
}

export function calculateP100Economics({
  hashpriceUsdPerPetahashDay,
  efficiencyJoulesPerTerahash,
  electricityUsdPerKwh,
  poolFeePercent = 0,
  hostingUsdPerDay = 0,
  uptimePercent = 100
} = {}) {
  for (const [name, value, minimum] of [
    ['hashpriceUsdPerPetahashDay', hashpriceUsdPerPetahashDay, 0],
    ['efficiencyJoulesPerTerahash', efficiencyJoulesPerTerahash, 0],
    ['electricityUsdPerKwh', electricityUsdPerKwh, 0],
    ['poolFeePercent', poolFeePercent, 0],
    ['hostingUsdPerDay', hostingUsdPerDay, 0],
    ['uptimePercent', uptimePercent, 0]
  ]) {
    if (!finite(value, minimum)) throw new Error(`P100_ECONOMIC_INPUT_INVALID:${name}`);
  }
  if (poolFeePercent > 100 || uptimePercent > 100) {
    throw new Error('P100_ECONOMIC_PERCENT_INVALID');
  }

  const targetTerahashesPerSecond = P100_TARGET.targetPetahashesPerSecond * 1000;
  const availability = uptimePercent / 100;
  const grossUsdPerDay = P100_TARGET.targetPetahashesPerSecond *
    hashpriceUsdPerPetahashDay * availability;
  const requiredPowerKw = efficiencyJoulesPerTerahash *
    targetTerahashesPerSecond / 1000;
  const electricityUsdPerDay = requiredPowerKw * 24 *
    electricityUsdPerKwh * availability;
  const poolFeeUsdPerDay = grossUsdPerDay * poolFeePercent / 100;
  const netUsdPerDay = grossUsdPerDay - electricityUsdPerDay -
    poolFeeUsdPerDay - hostingUsdPerDay;
  const revenueAfterFixedCosts = grossUsdPerDay - poolFeeUsdPerDay - hostingUsdPerDay;
  const breakEvenJoulesPerTerahash = electricityUsdPerKwh === 0 || availability === 0
    ? null
    : revenueAfterFixedCosts * 1000 /
      (targetTerahashesPerSecond * 24 * electricityUsdPerKwh * availability);

  return Object.freeze({
    targetPetahashesPerSecond: P100_TARGET.targetPetahashesPerSecond,
    targetTerahashesPerSecond,
    hashpriceUsdPerPetahashDay,
    efficiencyJoulesPerTerahash,
    electricityUsdPerKwh,
    poolFeePercent,
    hostingUsdPerDay,
    uptimePercent,
    requiredPowerKw,
    grossUsdPerDay,
    electricityUsdPerDay,
    poolFeeUsdPerDay,
    netUsdPerDay,
    grossUsdPerThirtyDays: grossUsdPerDay * 30,
    netUsdPerThirtyDays: netUsdPerDay * 30,
    breakEvenJoulesPerTerahash,
    economicallyPositive: netUsdPerDay > 0
  });
}

/** Generic admission gate for any worker objective inventory. */
export function assessWorkerAdmission({targets, measurements, authority, economics} = {}) {
  const blockers = [];
  const objective = Object.freeze(targets ?? []);
  if (objective.length === 0) blockers.push('P100_WORKER_OBJECTIVE_EMPTY');
  const byMiner = new Map((measurements ?? []).map(item => [item?.minerId, item]));

  for (const target of objective) {
    const measured = byMiner.get(target.minerId);
    if (!measured) {
      blockers.push(`P100_MEASUREMENT_MISSING:${target.minerId}`);
      continue;
    }
    if (!finite(measured.petahashesPerSecond) ||
        measured.petahashesPerSecond < target.targetPetahashesPerSecond) {
      blockers.push(`P100_HASHRATE_TARGET_NOT_MET:${target.minerId}`);
    }
    if (!finite(measured.joulesPerTerahash) ||
        !evidenceId(measured.executionEvidenceId)) {
      blockers.push(`P100_EXECUTION_EVIDENCE_INVALID:${target.minerId}`);
    }
  }

  for (const name of [
    'runtimeAuthorizationId', 'formulaDecisionId', 'veritasPreReceiptId',
    'veritasPostReceiptId', 'receiptReadbackId', 'learningReadbackId'
  ]) {
    if (!evidenceId(authority?.[name])) blockers.push(`P100_AUTHORITY_MISSING:${name}`);
  }

  if (!economics?.economicallyPositive) blockers.push('P100_ECONOMICS_NOT_POSITIVE');
  if (finite(economics?.breakEvenJoulesPerTerahash) && measurements?.some(item =>
    item.joulesPerTerahash > economics.breakEvenJoulesPerTerahash)) {
    blockers.push('P100_BREAK_EVEN_EFFICIENCY_EXCEEDED');
  }

  return Object.freeze({
    admitted: blockers.length === 0,
    status: blockers.length === 0
      ? 'READY_FOR_INDEPENDENT_PRODUCTION_REVIEW'
      : 'P100_ADMISSION_BLOCKED',
    workerCount: objective.length,
    blockers: Object.freeze(blockers)
  });
}

/** Backward-compatible P100 gate using the immutable five-worker research objective. */
export function assessP100Admission(options = {}) {
  return assessWorkerAdmission({targets: P100_TARGET.miners, ...options});
}
