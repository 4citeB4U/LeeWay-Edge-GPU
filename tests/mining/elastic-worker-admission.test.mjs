/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.TESTS
TAG: LEEWAY.MINING.ELASTIC_ADMISSION.TEST.V1
WHAT: Verify elastic, resource-governed worker admission with no arbitrary count ceiling.
WHY: Prove scale from 1 to beyond 1000 workers without multiplying reported throughput.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: tests/mining/elastic-worker-admission.test.mjs
WHEN: 2026-12-13.
HOW: Bounded node:test assertions over objective generation, admission gates and reference benchmark.
LICENSE: MIT
*/

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  P100_TARGET,
  assessP100Admission,
  assessWorkerAdmission,
  buildWorkerTargets,
  resolveWorkerRequest
} from '../../mining/p100-contract.mjs';
import {runP100ReferenceBenchmark} from '../../mining/p100-benchmark.mjs';

const AUTHORITY = {
  runtimeAuthorizationId: 'runtime-1',
  formulaDecisionId: 'formula-1',
  veritasPreReceiptId: 'pre-1',
  veritasPostReceiptId: 'post-1',
  receiptReadbackId: 'receipt-1',
  learningReadbackId: 'learning-1'
};

test('P100 objective declares no architectural worker ceiling', () => {
  assert.equal(P100_TARGET.architecturalWorkerCeiling, null);
  assert.equal(P100_TARGET.workerCountPolicy, 'ELASTIC_RESOURCE_GOVERNED');
});

test('worker objectives scale from 1 to 10000 without a fixed limit', () => {
  for (const count of [1, 5, 10, 50, 100, 1000, 10000]) {
    const plan = resolveWorkerRequest({workerCount: count, availableCapacity: Infinity});
    assert.equal(plan.requestedWorkerCount, count);
    assert.equal(plan.admittedWorkerCount, count);
    assert.equal(plan.resourceLimited, false);
    const targets = buildWorkerTargets({workerCount: count, availableCapacity: Infinity});
    assert.equal(targets.length, count);
    assert.equal(new Set(targets.map(item => item.minerId)).size, count);
  }
});

test('admission is governed by actually available capacity', () => {
  const plan = resolveWorkerRequest({workerCount: 1000, availableCapacity: 24});
  assert.equal(plan.requestedWorkerCount, 1000);
  assert.equal(plan.admittedWorkerCount, 24);
  assert.equal(plan.resourceLimited, true);
  assert.equal(buildWorkerTargets({workerCount: 1000, availableCapacity: 24}).length, 24);
});

test('invalid worker requests fail closed', () => {
  for (const value of [0, -1, 1.5, Number.NaN, '5']) {
    assert.throws(() => resolveWorkerRequest({workerCount: value}), /P100_WORKER_COUNT_INVALID/);
  }
  assert.throws(() => resolveWorkerRequest({workerCount: 5, availableCapacity: 0}),
    /P100_AVAILABLE_CAPACITY_INVALID/);
});

test('per-worker targets divide the configured objective exactly', () => {
  const targets = buildWorkerTargets({
    workerCount: 10, availableCapacity: Infinity, targetPetahashesPerSecond: 100
  });
  assert.equal(targets.length, 10);
  assert.equal(targets.reduce((sum, item) => sum + item.targetPetahashesPerSecond, 0), 100);
  assert.equal(targets[0].targetPetahashesPerSecond, 10);
});

test('generic admission gate requires evidence for every admitted worker', () => {
  const targets = buildWorkerTargets({workerCount: 10, availableCapacity: Infinity});
  const result = assessWorkerAdmission({
    targets, measurements: [], authority: AUTHORITY, economics: {economicallyPositive: true}
  });
  assert.equal(result.admitted, false);
  assert.equal(result.workerCount, 10);
  assert.equal(result.blockers.filter(item => item.includes('MEASUREMENT_MISSING')).length, 10);
  assert.equal(result.blockers.filter(item => item.includes('AUTHORITY_MISSING')).length, 0);
});

test('legacy P100 gate preserves its five-worker research objective', () => {
  const result = assessP100Admission({
    measurements: [], authority: AUTHORITY, economics: {economicallyPositive: true}
  });
  assert.equal(result.blockers.filter(item => item.includes('MEASUREMENT_MISSING')).length, 5);
});

test('bounded benchmark accepts elastic worker counts and never multiplies throughput', async () => {
  const one = await runP100ReferenceBenchmark({iterationsPerMiner: 1000, workerCount: 1, resourceCapacity: 24});
  assert.equal(one.admittedWorkerCount, 1);
  assert.equal(one.totalHashes, 1000);
  assert.equal(one.throughputMultiplierApplied, false);
  assert.equal(one.throughputIsMeasured, true);

  const two = await runP100ReferenceBenchmark({iterationsPerMiner: 1000, workerCount: 2, resourceCapacity: 24});
  assert.equal(two.admittedWorkerCount, 2);
  assert.equal(two.totalHashes, 2000);
  assert.ok(two.hashesPerSecond > 0);
  assert.equal(two.throughputMultiplierApplied, false);
});

test('benchmark refuses to admit more workers than available capacity', async () => {
  const result = await runP100ReferenceBenchmark({
    iterationsPerMiner: 500, workerCount: 1000, resourceCapacity: 4
  });
  assert.equal(result.requestedWorkerCount, 1000);
  assert.equal(result.admittedWorkerCount, 4);
  assert.equal(result.resourceLimited, true);
  assert.equal(result.miners.length, 4);
  assert.equal(result.totalHashes, 2000);
});
