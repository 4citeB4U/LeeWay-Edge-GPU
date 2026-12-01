#!/usr/bin/env node
import {startP100ControlPlane} from '../mining/p100-control-plane.mjs';

const server = await startP100ControlPlane();
const address = server.address();
console.log(JSON.stringify({
  status: 'LEEWAY_MINING_P100_CONTROL_PLANE_READY',
  address: typeof address === 'object' ? address : null,
  executionAuthorized: false
}));
