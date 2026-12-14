/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.WORKPLANE_CONSUMER
TAG: LEEWAY.LCE.WORKPLANE_CONSUMER.V1
WHAT: Read-only adoption boundary from an authorized Persistent Workplane job to LCE.
WHY: Consume durable job custody without creating a second queue, scheduler or dispatch.
WHO: Creator-authorized LeeWay engineering; Runtime owns job authority and dispatch.
WHERE: contracts/lce-workplane-consumer.mjs
WHEN: 2026-12-13.
HOW: Identity binding, authority callback, fail closed, no enqueue/control/dispatch call.
LICENSE: MIT
ASSURANCE: Compatibility boundary only; no existing job is claimed or modified.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
export const REQUIRED_JOB_FIELDS = Object.freeze(['jobId', 'tenantId', 'workOrderId', 'workerId',
  'reservationId', 'allocationId', 'resourceId', 'fencingToken', 'routeDigest',
  'expiresAt', 'authorizationProvenance']);

export function createWorkplaneConsumer({client, validateJobAuthority} = {}) {
  if (!client || typeof client.getJob !== 'function') fail('LCE_WORKPLANE_CLIENT_INVALID');
  if (typeof validateJobAuthority !== 'function') fail('LCE_WORKPLANE_AUTHORITY_VALIDATOR_UNBOUND');

  async function adopt(jobId) {
    if (!ID.test(jobId ?? '')) fail('LCE_WORKPLANE_JOB_ID_INVALID');
    const job = await client.getJob(jobId);
    if (!job || typeof job !== 'object') fail('LCE_WORKPLANE_JOB_NOT_FOUND');
    if (job.jobId !== jobId) fail('LCE_WORKPLANE_JOB_SUBSTITUTED');
    const missing = REQUIRED_JOB_FIELDS.filter(field => {
      const value = job[field];
      return value === undefined || value === null ||
        (typeof value === 'string' && !value.trim());
    });
    if (missing.length) fail(`LCE_WORKPLANE_JOB_FIELD_MISSING_${missing[0]}`);
    if (!Number.isSafeInteger(job.fencingToken) || job.fencingToken < 1) fail('LCE_WORKPLANE_FENCE_INVALID');
    if (Number.isNaN(Date.parse(job.expiresAt)) || Date.parse(job.expiresAt) <= Date.now()) {
      fail('LCE_WORKPLANE_ROUTE_EXPIRED');
    }
    const authority = await validateJobAuthority(job);
    if (!authority || authority.status !== 'PASS') fail('LCE_WORKPLANE_JOB_AUTHORITY_INVALID');
    for (const field of REQUIRED_JOB_FIELDS) {
      if (authority[field] !== job[field]) fail(`LCE_WORKPLANE_AUTHORITY_MISMATCH_${field}`);
    }
    return Object.freeze({
      schema: 'leeway.lce.workplane-adopted-job.v1',
      jobId: job.jobId, tenantId: job.tenantId, workOrderId: job.workOrderId,
      workerId: job.workerId, reservationId: job.reservationId,
      allocationId: job.allocationId, resourceId: job.resourceId,
      fencingToken: job.fencingToken, routeDigest: job.routeDigest,
      expiresAt: job.expiresAt, authorizationProvenance: job.authorizationProvenance,
      dispatchState: 'NOT_DISPATCHED', productionAccepted: false
    });
  }

  return Object.freeze({schema: 'leeway.lce.workplane-consumer.v1',
    operations: Object.freeze(['adoptJobForCompatibility']), adopt});
}
