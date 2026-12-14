/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.QUALIFICATION
TAG: LEEWAY.MINING.P100.BENCHMARK.V2_ELASTIC
WHAT: Measure a resource-governed SHA-256d reference baseline for any worker count.
WHY: Replace throughput speculation with actual host observations at elastic scale.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/p100-benchmark.mjs
WHEN: 2026-12-01; 2026-12-13 elastic admission repair.
HOW: Resource-bounded worker threads, measured hashes only, no multiplier, no pool or grant.
LICENSE: MIT
*/

import os from 'node:os';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {P100_TARGET, resolveWorkerRequest, buildWorkerTargets} from './p100-contract.mjs';
import {headerWithNonce, sha256d} from './sha256d.mjs';

const GENESIS_HEADER =
  '01000000' + '00'.repeat(32) +
  '3ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa4b1e5e4a' +
  '29ab5f49ffff001d1dac2b7c';

const runWorker = ({minerId, iterations, startNonce}) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./sha256d-worker.mjs', import.meta.url), {
    workerData: {headerHex: GENESIS_HEADER, iterations, startNonce}
  });
  worker.once('message', result => resolve({minerId, ...result}));
  worker.once('error', reject);
  worker.once('exit', code => {
    if (code !== 0) reject(new Error(`P100_WORKER_EXIT:${minerId}:${code}`));
  });
});

export async function runP100ReferenceBenchmark({
  iterationsPerMiner = 10_000,
  workerCount,
  resourceCapacity = os.availableParallelism?.() ?? os.cpus().length,
  miners
} = {}) {
  if (!Number.isSafeInteger(iterationsPerMiner) ||
      iterationsPerMiner < 1 || iterationsPerMiner > 1_000_000) {
    throw new Error('P100_ITERATION_LIMIT_INVALID');
  }

  const plan = workerCount === undefined
    ? null
    : resolveWorkerRequest({workerCount, availableCapacity: resourceCapacity});
  const targets = miners ?? (plan
    ? buildWorkerTargets({
        workerCount,
        availableCapacity: resourceCapacity,
        targetPetahashesPerSecond: P100_TARGET.targetPetahashesPerSecond
      })
    : P100_TARGET.miners);

  const campaignStarted = process.hrtime.bigint();
  const workers = await Promise.all(targets.map((miner, index) => runWorker({
    minerId: miner.minerId,
    iterations: iterationsPerMiner,
    startNonce: index * iterationsPerMiner
  })));
  for (const [index, result] of workers.entries()) {
    const finalNonce = index * iterationsPerMiner + iterationsPerMiner - 1;
    const expected = sha256d(headerWithNonce(GENESIS_HEADER, finalNonce)).toString('hex');
    if (result.lastDigestHex !== expected) {
      throw new Error(`P100_WORKER_DIGEST_MISMATCH:${result.minerId}`);
    }
  }
  const campaignNanoseconds = Number(process.hrtime.bigint() - campaignStarted);
  const totalHashes = workers.reduce((sum, item) => sum + item.hashes, 0);
  const hashesPerSecond = totalHashes / (campaignNanoseconds / 1e9);
  const evidencePayload = JSON.stringify({
    schema: 'leeway.mining.p100.reference-benchmark.v2',
    requestedWorkerCount: plan?.requestedWorkerCount ?? targets.length,
    admittedWorkerCount: targets.length,
    resourceCapacity,
    totalHashes,
    campaignNanoseconds,
    workers
  });

  return Object.freeze({
    schema: 'leeway.mining.p100.reference-benchmark.v2',
    scope: 'LOCAL_CPU_REFERENCE_NOT_MINING_CAPACITY',
    algorithm: 'SHA-256d',
    targetPetahashesPerSecond: P100_TARGET.targetPetahashesPerSecond,
    requestedWorkerCount: plan?.requestedWorkerCount ?? targets.length,
    admittedWorkerCount: targets.length,
    availableCapacity: resourceCapacity,
    resourceLimited: plan?.resourceLimited ?? false,
    throughputIsMeasured: true,
    throughputMultiplierApplied: false,
    workers: workers.map(item => Object.freeze({
      ...item,
      hashesPerSecond: item.hashes / (item.elapsedNanoseconds / 1e9)
    })),
    miners: workers.map(item => Object.freeze({
      ...item,
      hashesPerSecond: item.hashes / (item.elapsedNanoseconds / 1e9)
    })),
    totalHashes,
    campaignNanoseconds,
    hashesPerSecond,
    observedPetahashesPerSecond: hashesPerSecond / 1e15,
    targetRatio: hashesPerSecond /
      (P100_TARGET.targetPetahashesPerSecond * 1e15),
    logicalCpuCount: os.cpus().length,
    evidenceSha256: createHash('sha256').update(evidencePayload).digest('hex'),
    formulaEvaluation: 'NOT_EXECUTED',
    runtimeAuthorization: 'NOT_EXECUTED',
    independentVeritas: 'NOT_EXECUTED',
    poolConnection: 'NOT_CONFIGURED',
    productionAuthorized: false
  });
}
