/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.DIRECT_REVENUE
TAG: LEEWAY.MINING.P100.DIRECT_REVENUE_POLICY.V1
WHAT: Describe candidate pool and settlement integrations without authorizing external work or funds.
WHY: Keep LCE computation separate from external network credit and Creator-controlled treasury settlement.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/p100-direct-revenue-policy.mjs
WHEN: 2026-12-01.
HOW: Fail closed; expose only non-secret readiness metadata and deny every external side effect.
LICENSE: MIT
*/

const providerFields = Object.freeze({
  braiins: new Set(['applicationState', 'connectionState', 'payoutState']),
  unmineable: new Set(['applicationState', 'qualificationState', 'payoutState']),
  kraken: new Set(['applicationState', 'kybState', 'monitoringState', 'settlementState'])
});

const states = new Set([
  'NOT_STARTED', 'PREPARED', 'AWAITING_CREATOR', 'SUBMITTED', 'IN_REVIEW',
  'APPROVED', 'NOT_CONFIGURED', 'READ_ONLY_CONFIGURED', 'WITHHELD',
  'NOT_AUTHORIZED', 'NOT_CONNECTED'
]);

const readActions = new Map([
  ['MINING_WORKER', new Set(['READ_ASSIGNED_JOB_STATUS'])],
  ['TREASURY_WATCHER', new Set(['READ_POOL_STATUS', 'READ_TREASURY_STATUS'])],
  ['CREATOR', new Set(['READ_POOL_STATUS', 'READ_TREASURY_STATUS'])]
]);

const validateProvider = (name, value = {}) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`P100_DIRECT_REVENUE_PROVIDER_INVALID:${name}`);
  }
  for (const [key, state] of Object.entries(value)) {
    if (!providerFields[name].has(key)) {
      throw new Error(`P100_DIRECT_REVENUE_FIELD_PROHIBITED:${name}:${key}`);
    }
    if (!states.has(state)) {
      throw new Error(`P100_DIRECT_REVENUE_STATE_INVALID:${name}:${key}`);
    }
  }
  return value;
};

export const P100_DIRECT_REVENUE_POLICY = Object.freeze({
  schema: 'leeway.mining.p100.direct-revenue-policy.v1',
  executionAuthority: 'LEEWAY_LCE_ONLY',
  externalServicesRole: 'NETWORK_AND_SETTLEMENT_INTERFACES_ONLY',
  conventionalHardwareProcurementAllowed: false,
  rentedComputeAllowed: false,
  physicalGpuAccelerationAllowed: false,
  plaintextStratumV1Allowed: false,
  poolConnectionAuthorized: false,
  shareSubmissionAuthorized: false,
  payoutAddressChangeAuthorized: false,
  automatedSaleAuthorized: false,
  withdrawalAuthorized: false,
  accountCreationAuthorized: false,
  credentialsAccepted: false,
  privateKeysAccepted: false,
  integrationMode: 'READ_ONLY_METADATA_ONLY'
});

export function assertP100DirectRevenueActionAllowed({actor, action} = {}) {
  if (typeof actor !== 'string' || typeof action !== 'string') {
    throw new Error('P100_DIRECT_REVENUE_ACTION_INVALID');
  }
  if (readActions.get(actor)?.has(action)) return true;
  throw new Error(`P100_DIRECT_REVENUE_ACTION_WITHHELD:${actor}:${action}`);
}

export function createP100DirectRevenueReadiness({braiins = {}, unmineable = {}, kraken = {}} = {}) {
  const braiinsState = validateProvider('braiins', braiins);
  const unmineableState = validateProvider('unmineable', unmineable);
  const krakenState = validateProvider('kraken', kraken);
  return Object.freeze({
    schema: 'leeway.mining.p100.direct-revenue-readiness.v1',
    policy: P100_DIRECT_REVENUE_POLICY,
    braiins: Object.freeze({
      role: 'PROPOSED_PRODUCTION_POOL_CANDIDATE',
      applicationState: braiinsState.applicationState ?? 'PREPARED',
      connectionState: braiinsState.connectionState ?? 'NOT_CONNECTED',
      payoutState: braiinsState.payoutState ?? 'WITHHELD',
      permittedTransport: Object.freeze(['STRATUM_V2', 'STRATUM_V1_TLS_WITH_VALIDATED_CERTIFICATE'])
    }),
    unmineable: Object.freeze({
      role: 'PROPOSED_NON_PRODUCTION_QUALIFICATION_CANDIDATE',
      applicationState: unmineableState.applicationState ?? 'PREPARED',
      qualificationState: unmineableState.qualificationState ?? 'NOT_AUTHORIZED',
      payoutState: unmineableState.payoutState ?? 'WITHHELD',
      permittedTransport: Object.freeze(['TLS_ONLY_AFTER_CREATOR_AND_EVIDENCE_GATES'])
    }),
    kraken: Object.freeze({
      role: 'PROPOSED_SETTLEMENT_CANDIDATE',
      applicationState: krakenState.applicationState ?? 'AWAITING_CREATOR',
      kybState: krakenState.kybState ?? 'AWAITING_CREATOR',
      monitoringState: krakenState.monitoringState ?? 'NOT_CONFIGURED',
      settlementState: krakenState.settlementState ?? 'WITHHELD',
      permittedReadOnlyScopes: Object.freeze([
        'QUERY_FUNDS', 'QUERY_CLOSED_ORDERS_AND_TRADES', 'QUERY_LEDGER', 'EXPORT_DATA'
      ])
    }),
    lceMiningAdapter: 'NOT_IMPLEMENTED_NO_NATIVE_SHA256D_EXPORT_INSPECTED',
    activation: 'DIRECT_REVENUE_OPERATIONS_WITHHELD'
  });
}
