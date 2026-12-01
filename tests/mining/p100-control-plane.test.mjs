import test from 'node:test';
import assert from 'node:assert/strict';
import {startP100ControlPlane} from '../../mining/p100-control-plane.mjs';

const withServer = async callback => {
  const server = await startP100ControlPlane({host: '127.0.0.1', port: 0});
  try {
    const {port} = server.address();
    await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
};

test('control plane is live while execution remains withheld', async () => {
  await withServer(async base => {
    const health = await fetch(`${base}/health`).then(response => response.json());
    const status = await fetch(`${base}/v1/p100/status`).then(response => response.json());
    assert.equal(health.status, 'LEEWAY_MINING_P100_CONTROL_PLANE_READY');
    assert.equal(health.executionAuthorized, false);
    assert.equal(status.miners.length, 5);
    assert.ok(status.miners.every(miner => miner.state === 'UNENROLLED'));
    assert.equal(status.executionPlane, 'WITHHELD_PENDING_AUTHENTICATED_ASIC_WORKERS');
    assert.equal(status.economicsStatus, 'SCENARIO_NOT_LIVE_REVENUE');
  });
});

test('start route fails closed without the full authority chain', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/v1/p100/start`, {method: 'POST'});
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.status, 'P100_PRODUCTION_AUTHORITY_REQUIRED');
    assert.ok(body.required.includes('pool-and-payout-authorization'));
  });
});
