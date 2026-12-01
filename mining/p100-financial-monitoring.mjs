/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.FINANCIAL_MONITORING
TAG: LEEWAY.MINING.P100.FINANCIAL_READINESS.V1
WHAT: Describe read-only Foundry and Coinbase readiness without carrying credentials or authorizing funds.
WHY: Integrate financial observability while preserving Creator-exclusive financial authority.
WHO: Creator-authorized LeeWay Mining Division contributors.
WHERE: mining/p100-financial-monitoring.mjs
WHEN: 2026-12-01.
HOW: Zero-spend policy, allowlisted metadata fields and fail-closed provider states.
LICENSE: MIT
*/

const providerFields = Object.freeze({
  foundry: new Set([
    'applicationState', 'kybState', 'monitoringState', 'payoutAddressState'
  ]),
  coinbase: new Set([
    'applicationState', 'kybState', 'monitoringState', 'settlementState'
  ])
});

const states = new Set([
  'NOT_STARTED', 'PREPARED', 'AWAITING_CREATOR', 'SUBMITTED', 'IN_REVIEW',
  'APPROVED', 'NOT_CONFIGURED', 'READ_ONLY_CONFIGURED', 'WITHHELD'
]);

const validateProvider = (name, value = {}) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`P100_FINANCIAL_PROVIDER_INVALID:${name}`);
  }
  for (const key of Object.keys(value)) {
    if (!providerFields[name].has(key)) {
      throw new Error(`P100_FINANCIAL_FIELD_PROHIBITED:${name}:${key}`);
    }
    if (!states.has(value[key])) {
      throw new Error(`P100_FINANCIAL_STATE_INVALID:${name}:${key}`);
    }
  }
  return value;
};

export const P100_FINANCIAL_POLICY = Object.freeze({
  schema: 'leeway.mining.p100.financial-policy.v1',
  creatorExclusiveFinancialAuthority: true,
  newCommitmentLimitUsd: 0,
  purchasesAuthorized: false,
  transfersAuthorized: false,
  miningActivationAuthorized: false,
  privateKeysAcceptedByMonitoringPlane: false,
  credentialsAcceptedByMonitoringPlane: false,
  integrationMode: 'READ_ONLY_METADATA_ONLY'
});

export function createP100FinancialReadiness({foundry = {}, coinbase = {}} = {}) {
  const foundryState = validateProvider('foundry', foundry);
  const coinbaseState = validateProvider('coinbase', coinbase);
  return Object.freeze({
    schema: 'leeway.mining.p100.financial-readiness.v1',
    policy: P100_FINANCIAL_POLICY,
    foundry: Object.freeze({
      applicationState: foundryState.applicationState ?? 'PREPARED',
      kybState: foundryState.kybState ?? 'AWAITING_CREATOR',
      monitoringState: foundryState.monitoringState ?? 'NOT_CONFIGURED',
      payoutAddressState: foundryState.payoutAddressState ?? 'WITHHELD',
      intendedReadOnlySignals: Object.freeze([
        'worker-hashrate', 'accepted-shares', 'rejected-shares',
        'btc-earnings', 'payout-status'
      ])
    }),
    coinbase: Object.freeze({
      applicationState: coinbaseState.applicationState ?? 'AWAITING_CREATOR',
      kybState: coinbaseState.kybState ?? 'AWAITING_CREATOR',
      monitoringState: coinbaseState.monitoringState ?? 'NOT_CONFIGURED',
      settlementState: coinbaseState.settlementState ?? 'WITHHELD',
      intendedReadOnlySignals: Object.freeze([
        'btc-deposit-status', 'btc-balance', 'usd-settlement-status',
        'account-activity'
      ])
    }),
    activation: 'FINANCIAL_OPERATIONS_WITHHELD'
  });
}
