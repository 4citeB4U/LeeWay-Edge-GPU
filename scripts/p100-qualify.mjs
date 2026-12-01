#!/usr/bin/env node
import {calculateP100Economics, assessP100Admission} from '../mining/p100-contract.mjs';
import {runP100ReferenceBenchmark} from '../mining/p100-benchmark.mjs';

const iterationsPerMiner = Number(process.env.LEEWAY_P100_ITERATIONS ?? 10_000);
const benchmark = await runP100ReferenceBenchmark({iterationsPerMiner});
const measuredEfficiency = process.env.LEEWAY_P100_EFFICIENCY;
const economics = measuredEfficiency === undefined ? null : calculateP100Economics({
  hashpriceUsdPerPetahashDay: Number(process.env.LEEWAY_P100_HASHPRICE),
  efficiencyJoulesPerTerahash: Number(measuredEfficiency),
  electricityUsdPerKwh: Number(process.env.LEEWAY_P100_ELECTRICITY),
  poolFeePercent: Number(process.env.LEEWAY_P100_POOL_FEE ?? 0),
  hostingUsdPerDay: Number(process.env.LEEWAY_P100_HOSTING_DAILY ?? 0)
});
const admission = assessP100Admission({measurements: [], authority: {}, economics});

console.log(JSON.stringify({
  benchmark,
  economicsStatus: economics
    ? 'SCENARIO_NOT_LIVE_REVENUE'
    : 'WITHHELD_PENDING_MEASURED_LEEWAY_EFFICIENCY',
  economics,
  admission
}, null, 2));
