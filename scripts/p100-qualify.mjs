#!/usr/bin/env node
import {calculateP100Economics, assessP100Admission} from '../mining/p100-contract.mjs';
import {runP100ReferenceBenchmark} from '../mining/p100-benchmark.mjs';

const iterationsPerMiner = Number(process.env.LEEWAY_P100_ITERATIONS ?? 10_000);
const benchmark = await runP100ReferenceBenchmark({iterationsPerMiner});
const economics = calculateP100Economics({
  hashpriceUsdPerPetahashDay: Number(process.env.LEEWAY_P100_HASHPRICE ?? 26.45),
  efficiencyJoulesPerTerahash: Number(process.env.LEEWAY_P100_EFFICIENCY ?? 13.5),
  electricityUsdPerKwh: Number(process.env.LEEWAY_P100_ELECTRICITY ?? 0.05),
  poolFeePercent: Number(process.env.LEEWAY_P100_POOL_FEE ?? 2),
  hostingUsdPerDay: Number(process.env.LEEWAY_P100_HOSTING_DAILY ?? 0)
});
const admission = assessP100Admission({measurements: [], authority: {}, economics});

console.log(JSON.stringify({benchmark, economics, admission}, null, 2));
