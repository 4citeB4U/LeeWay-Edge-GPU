import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P100_TARGET, calculateP100Economics, assessP100Admission
} from '../../mining/p100-contract.mjs';

test('P100 is five isolated 20 PH/s targets totaling 100 PH/s', () => {
  assert.equal(P100_TARGET.miners.length, 5);
  assert.equal(P100_TARGET.miners.reduce(
    (sum, miner) => sum + miner.targetPetahashesPerSecond, 0), 100);
  assert.equal(new Set(P100_TARGET.miners.map(item => item.minerId)).size, 5);
});

test('economics reproduce the bounded 13.5 J/TH scenario', () => {
  const result = calculateP100Economics({
    hashpriceUsdPerPetahashDay: 26.45,
    efficiencyJoulesPerTerahash: 13.5,
    electricityUsdPerKwh: 0.05,
    poolFeePercent: 0
  });
  assert.equal(result.requiredPowerKw, 1350);
  assert.equal(result.grossUsdPerDay, 2645);
  assert.equal(result.electricityUsdPerDay, 1620);
  assert.equal(result.netUsdPerDay, 1025);
  assert.ok(Math.abs(result.breakEvenJoulesPerTerahash - 22.0416666667) < 1e-9);
});

test('target labels and self-asserted economics cannot admit production', () => {
  const economics = calculateP100Economics({
    hashpriceUsdPerPetahashDay: 26.45,
    efficiencyJoulesPerTerahash: 10,
    electricityUsdPerKwh: 0.05
  });
  const result = assessP100Admission({measurements: [], authority: {}, economics});
  assert.equal(result.admitted, false);
  assert.equal(result.blockers.filter(item => item.includes('MEASUREMENT_MISSING')).length, 5);
  assert.ok(result.blockers.some(item => item.includes('runtimeAuthorizationId')));
});
