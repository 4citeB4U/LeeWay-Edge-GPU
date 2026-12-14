import test from 'node:test';
import assert from 'node:assert/strict';
import {runP100ReferenceBenchmark} from '../../mining/p100-benchmark.mjs';

test('bounded campaign runs five workers and remains non-authorizing', async () => {
  const result = await runP100ReferenceBenchmark({iterationsPerMiner: 25});
  assert.equal(result.miners.length, 5);
  assert.equal(result.totalHashes, 125);
  assert.ok(result.hashesPerSecond > 0);
  assert.equal(result.productionAuthorized, false);
  assert.equal(result.poolConnection, 'NOT_CONFIGURED');
  assert.equal(result.independentVeritas, 'NOT_EXECUTED');
});

test('campaign iteration count is bounded', async () => {
  await assert.rejects(
    () => runP100ReferenceBenchmark({iterationsPerMiner: 1_000_001}),
    /P100_ITERATION_LIMIT_INVALID/
  );
});
