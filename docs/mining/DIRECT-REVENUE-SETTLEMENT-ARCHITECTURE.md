# LeeWay Mining — direct revenue and settlement architecture

Status: `CANDIDATES_PREPARED_NOT_CONNECTED`. This document organizes the Creator's direct-revenue design. It does not establish a pool account, settlement account, payout address, external workload, accepted share, Bitcoin balance, sale, withdrawal, or revenue.

## Canonical separation

| Boundary | LeeWay authority | External interface |
| --- | --- | --- |
| Compute | LCE only; no rented compute, ASICs, or physical-GPU acceleration | None |
| Pool network | Mining Gateway may only receive work and submit validated shares after separate authorization | Braiins is the production-pool candidate; unMineable is a non-production qualification candidate |
| Verification | Formula, Protection, Guardian, Stabilization, Royal Cubit, Veritas and the Mining Ledger | A pool may independently accept or reject a submitted share |
| Treasury | Creator-exclusive custody and settlement approval | Kraken is a proposed settlement candidate |
| Monitoring | Read-only status/ledger data only | Narrow, separately created read-only provider access if later approved |

There is no native SHA-256d mining export or Stratum client inspected in this checkout. The current Node SHA-256d code is a bounded correctness reference. `leeway_gpu.dll` must not be claimed as the mining executor until its actual SHA-256d export contract is located, bound, and independently qualified.

## Candidate accounts — direct Creator participation required

1. **Braiins Pool — proposed production candidate.** Create nothing until the Creator directly enters the business email, password, MFA and any KYB information. If a later connection is authorized, prefer Stratum V2; accept Stratum V1 only with TLS and validated certificates. Plaintext Stratum V1 is prohibited.
2. **unMineable — proposed non-production qualification candidate.** Do not create an account, configure a payout currency, or connect a worker. A future test requires a specific Creator grant, the LCE adapter qualification, Formula/Runtime/Veritas/Receipt/Learning evidence, and a separately approved payout destination.
3. **Kraken Business — proposed settlement candidate.** Do not open or submit an account without the Creator. Business KYB, bank details, terms, MFA, API-key creation, deposit addresses, conversion and withdrawal all stay Creator-controlled.

The previous Foundry/Coinbase preparation remains historical candidate research only. No provider is selected, active or funded.

The exact Creator handoff sequence, provider links, document preparation and initial security baseline are in `docs/mining/ACCOUNT-LAUNCH-PACKET.md`.

## Enforced restrictions

`mining/p100-direct-revenue-policy.mjs` makes the following explicit:

- pools and exchange are interface candidates, not compute authorities;
- no account creation, pool connection, share submission, payout-address changes, asset sales or withdrawals are authorized **at the current gate**;
- no credentials, private keys, or unknown provider fields are accepted;
- only narrow status reads are modeled;
- a mining worker has no treasury authority; a treasury watcher has no trading or withdrawal authority; and the Creator must directly approve any future external action;
- the current implementation reports `DIRECT_REVENUE_OPERATIONS_WITHHELD_PENDING_PROMOTION`.

This is not a permanent read-only lock. A scoped, expiring Creator action grant plus LCE execution, Formula, Runtime, Veritas PRE/POST, Receipt and Learning Ledger evidence can create a promotion request. The actual adapter must independently verify that request before it can perform its one bound action. A promotion is action-specific: accepting a pool connection does not authorize a payout change, sale or withdrawal.

## Production gates

1. Inspect and bind a genuine native LCE SHA-256d export without a replacement engine.
2. Receive one genuine external job through a secure, Creator-authorized protocol.
3. Prove that LCE—not a substitute—performed the candidate work.
4. Obtain Formula, Runtime, independent Veritas PRE/POST, Receipt, and Learning Ledger evidence.
5. Receive a pool-accepted share and separately confirm any credited earning.
6. Complete business-account KYB under Creator control.
7. Create a separate read-only monitoring credential only if the Creator expressly approves it; never grant trading, withdrawal, address-management, or key-management permissions.
8. Require a new Creator authorization for each conversion, payout-address change, transfer, or withdrawal.

No checkbox in this document is production evidence. The policy code blocks all listed external effects today.
