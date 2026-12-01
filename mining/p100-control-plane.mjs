/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.CONTROL_PLANE
TAG: LEEWAY.MINING.P100.CLOUD_CONTROL.V1
WHAT: Expose the permanent, device-agnostic Project P100 control-plane status.
WHY: Keep orchestration online while LeeWay software-compute workers remain replaceable adapters.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/p100-control-plane.mjs
WHEN: 2026-12-01.
HOW: Read-only HTTP projection plus fail-closed production start boundary.
LICENSE: MIT
*/

import http from 'node:http';
import {P100_TARGET, calculateP100Economics} from './p100-contract.mjs';
import {createP100FinancialReadiness} from './p100-financial-monitoring.mjs';
import {createP100DirectRevenueReadiness} from './p100-direct-revenue-policy.mjs';

const json = (response, status, body) => {
  const bytes = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': bytes.length,
    'cache-control': 'no-store'
  });
  response.end(bytes);
};

export function createP100Snapshot({economicAssumptions} = {}) {
  const economics = economicAssumptions
    ? calculateP100Economics(economicAssumptions)
    : null;
  return Object.freeze({
    schema: 'leeway.mining.p100.control-plane.v1',
    divisionId: P100_TARGET.divisionId,
    projectId: P100_TARGET.projectId,
    algorithm: P100_TARGET.algorithm,
    targetPetahashesPerSecond: P100_TARGET.targetPetahashesPerSecond,
    schedule: P100_TARGET.schedule,
    controlPlane: 'READY',
    executionPlane: 'WITHHELD_PENDING_QUALIFIED_LEEWAY_COMPUTE_WORKERS',
    productionAuthorization: 'NOT_AUTHORIZED',
    miners: P100_TARGET.miners.map(miner => ({...miner, state: 'UNENROLLED'})),
    economicsStatus: economics
      ? 'SCENARIO_NOT_LIVE_REVENUE'
      : 'WITHHELD_PENDING_MEASURED_LEEWAY_EFFICIENCY',
    economics
  });
}

export function createP100RequestHandler(options = {}) {
  const snapshot = createP100Snapshot(options);
  const financialReadiness = createP100FinancialReadiness();
  const directRevenueReadiness = createP100DirectRevenueReadiness();
  return (request, response) => {
    const url = new URL(request.url ?? '/', 'http://p100.invalid');
    if (request.method === 'GET' && url.pathname === '/health') {
      return json(response, 200, {
        status: 'LEEWAY_MINING_P100_CONTROL_PLANE_READY',
        executionAuthorized: false
      });
    }
    if (request.method === 'GET' && url.pathname === '/v1/p100/status') {
      return json(response, 200, snapshot);
    }
    if (request.method === 'GET' && url.pathname === '/v1/p100/financial-readiness') {
      return json(response, 200, financialReadiness);
    }
    if (request.method === 'GET' && url.pathname === '/v1/p100/direct-revenue-readiness') {
      return json(response, 200, directRevenueReadiness);
    }
    if (request.method === 'POST' && url.pathname === '/v1/p100/start') {
      return json(response, 503, {
        status: 'P100_PRODUCTION_AUTHORITY_REQUIRED',
        required: [
          'qualified-leeway-compute-workers', 'runtime-authorization', 'formula-decision',
          'veritas-pre-post', 'receipt-readback', 'learning-readback',
          'pool-and-payout-authorization'
        ]
      });
    }
    return json(response, 404, {status: 'P100_ROUTE_NOT_FOUND'});
  };
}

export function startP100ControlPlane({
  host = process.env.LEEWAY_P100_HOST ?? '0.0.0.0',
  port = Number(process.env.PORT ?? 18080),
  economicAssumptions
} = {}) {
  // Port 0 is reserved for an operating-system-selected ephemeral test port.
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('P100_PORT_INVALID');
  }
  const server = http.createServer(createP100RequestHandler({economicAssumptions}));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
