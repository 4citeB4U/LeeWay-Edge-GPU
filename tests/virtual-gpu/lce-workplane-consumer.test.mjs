/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.WORKPLANE_CONSUMER.TEST.V1
WHAT: Validate read-only Persistent Workplane job adoption and authority binding.
WHY: Prevent duplicate queues, unauthorized dispatch and expired route adoption.
WHO: Creator-authorized LeeWay engineering; synthetic client is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-workplane-consumer.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Development tests only; no live job is read, claimed or modified.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkplaneConsumer, REQUIRED_JOB_FIELDS} from '../../contracts/lce-workplane-consumer.mjs';

const job = (overrides = {}) => ({
  jobId: 'job-1', tenantId: 'tenant-a', workOrderId: 'work-1', workerId: 'LEEWAY-MINER-001',
  reservationId: 'reservation-1', allocationId: 'allocation-1', resourceId: 'cpu-matrix-1',
  fencingToken: 7, routeDigest: 'a'.repeat(64),
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  authorizationProvenance: 'runtime-grant-1', ...overrides
});
const authority = j => ({status: 'PASS', ...j});
const consumer = (overrides = {}) => createWorkplaneConsumer({
  client: {getJob: async id => job({jobId: id})},
  validateJobAuthority: async j => authority(j), ...overrides
});

test('adopts a fully authorized job without dispatch or production claim', async () => {
  const adopted = await consumer().adopt('job-2');
  assert.equal(adopted.jobId, 'job-2');
  assert.equal(adopted.tenantId, 'tenant-a');
  assert.equal(adopted.dispatchState, 'NOT_DISPATCHED');
  assert.equal(adopted.productionAccepted, false);
});

test('missing fields, stale fences and expired routes fail closed', async () => {
  const partial = job(); delete partial.reservationId;
  const c = createWorkplaneConsumer({client: {getJob: async () => partial},
    validateJobAuthority: async j => authority(j)});
  await assert.rejects(c.adopt('job-1'), /LCE_WORKPLANE_JOB_FIELD_MISSING_reservationId/);
  const stale = createWorkplaneConsumer({client: {getJob: async () => job({fencingToken: 0})},
    validateJobAuthority: async j => authority(j)});
  await assert.rejects(stale.adopt('job-1'), /LCE_WORKPLANE_FENCE_INVALID/);
  const expired = createWorkplaneConsumer({client: {getJob: async () =>
    job({expiresAt: new Date(Date.now() - 1000).toISOString()})},
    validateJobAuthority: async j => authority(j)});
  await assert.rejects(expired.adopt('job-1'), /LCE_WORKPLANE_ROUTE_EXPIRED/);
});

test('substituted jobs and authority mismatch are rejected', async () => {
  const substituted = createWorkplaneConsumer({client: {getJob: async () => job({jobId: 'different-job'})},
    validateJobAuthority: async j => ({status: 'PASS', ...j})});
  await assert.rejects(substituted.adopt('requested-job'), /LCE_WORKPLANE_JOB_SUBSTITUTED/);
  const mismatch = createWorkplaneConsumer({client: {getJob: async () => job()},
    validateJobAuthority: async j => ({...j, status: 'PASS', workOrderId: 'other'} )});
  await assert.rejects(mismatch.adopt('job-1'), /LCE_WORKPLANE_AUTHORITY_MISMATCH_workOrderId/);
  assert.throws(() => createWorkplaneConsumer({client: {getJob: async () => job()}}),
    /LCE_WORKPLANE_AUTHORITY_VALIDATOR_UNBOUND/);
  assert.equal(REQUIRED_JOB_FIELDS.length, 11);
});
