# LeeWay LCE - 17-Operation Authority Ledger

**Exact revision:** `5b5697a79378345d3e6b4a08b270403c677d69e5` (PR #34, 4citeB4U/LeeWay-Edge-GPU)
**Classification:** contributor source/consumer evidence only. Not production admission, Veritas PASS, receipt acceptance or live binding.
**Authenticated live bindings:** 0/17. **Operational disposition:** LCE_BLOCKED.

The 17 canonical operations in `core/governed-software-compute.mjs` (`REQUIRED_HOST_OPERATIONS`) are capabilities, not necessarily 17 distinct services. No substitute implementation is authorized.

## Operation matrix

| # | Operation | Owning component | Consumer | Required authority | Qualification evidence | Blocker | Next executable action |
|---|---|---|---|---|---|---|---|
| 1 | verifyCanonicalHost | Runtime Fabric | lce-host-adapter | authenticated host identity + source pin | TEST_ONLY source gate; 7/7 CI | no authenticated Runtime host binding | obtain Runtime enrollment |
| 2 | runtimeAuthorize | Runtime Fabric | governed-software-compute | signed runtime grant | TEST_ONLY adapter | no issuer signature/grant | obtain original issuer |
| 3 | formulaEvaluate | Golden Formula | lce-formula-consumer | canonical formula decision | live functional `inputHash=597c50b3...`, `resultHash=48e525ae...`, FORMULA_REPLAY_VERIFIED | no persisted authenticated production endpoint | obtain production endpoint/signer |
| 4 | formulaReplayVerify | Golden Formula | lce-formula-consumer | replay verification | source tests, adapter-bound replay | not bound to live provider | bind to original provider |
| 5 | veritasPre | Independent Veritas | governed-software-compute | PRE verdict + signature | source correlation gate | production signer/root absent | obtain independent signer |
| 6 | veritasPost | Independent Veritas | governed-software-compute | POST verdict + signature | source correlation gate | production signer/root absent | obtain independent signer |
| 7 | veritasVerify | Independent Veritas | governed-software-compute | signature verification | source gate | root offline | obtain root |
| 8 | ldwmdAcquire | LDWMD | mining/qualification handlers | durable exclusive lease | TEST_ONLY 8/8 Codex bundle | no production lease | integrate Codex TEST_ONLY interface (below) |
| 9 | ldwmdVerify | LDWMD | governed-software-compute | lease proof | TEST_ONLY source gate | no production lease | same |
| 10 | ldwmdRelease | LDWMD | governed-software-compute | verified release | TEST_ONLY source gate | no production lease | same |
| 11 | outputVerify | LeeWay GPU / CPU Matrix | governed-software-compute | independent output proof | TEST_ONLY source gate | resource authority UNBOUND; 0 qualified CPUs | obtain resource authority |
| 12 | continuumStore | Continuum | lce-continuum-recovery | functional persistent storage | consumer fail-closed; live `HTTP 409 ERR_SQLITE_ERROR` | provider storage unavailable | Codex provider repair; no DB mutation |
| 13 | continuumReadback | Continuum | lce-continuum-recovery | exact byte readback | source correlation gate | same | same |
| 14 | receiptAppend | Receipt Authority | lce-execution-lifecycle | append custody | source-qualified 44/44 candidate; PR #10 DRAFT head `36bee6a9...`; original payload_sha256 preserved | no durable admission; port 4120 inactive | owning contributor advances PR #10 |
| 15 | receiptReadback | Receipt Authority | lce-execution-lifecycle | append/readback correlation | source gate | same | same |
| 16 | learningAdmit | Learning Ledger | lce-execution-lifecycle | durable admission | PR #3 source-only, DRAFT | no durable admission | owner advances PR #3 |
| 17 | learningReadback | Learning Ledger | lce-execution-lifecycle | exact readback | source gate | same | same |

## Newly discovered unresolved findings (Codex review, exact head 5b5697a)

Codex automated review `6324283274`, summary `7686432737`, reported `has_unresolved_findings: true`. Four inline findings:

1. **P1 - `contracts/lce-qualification-handler.mjs:127`** - lifecycle checks require `veritasPre`, `veritasPost`, `receiptAppend`, `receiptReadback` on the result, but the real `createLceHostAdapter` delegates to `createGovernedSoftwareCompute`, whose result has only `status`, `requestId`, `resultSha256`, `receiptId`, `learningEventId`, etc. Every real execution fails with `VERITAS_WORK_CORRELATION_MISMATCH`; tests hid this by substituting a different adapter schema.
2. **P1 - `contracts/lce-mining-qualification-handler.mjs:143`** - LDWMD lease acquired before the cleanup `try/finally`; a failure in verify/submission leaks the lease. Zero release calls on blocked `ldwmdVerify`.
3. **P1 - `contracts/lce-mining-qualification-handler.mjs:113`** - `seen` and `highestFence` updated only after execution; concurrent identical orders both pass and both execute; distinct orders can move the fence backward.
4. **P2 - `contracts/lce-mining-qualification-handler.mjs:152`** - cancellation checked only at entry; abort during authorization/admission still produces `GOVERNED_SHA256D_QUALIFICATION_PASS`.

Repair plan: align handler to the real 17-operation result and call ledger; reserve work IDs/fence before first await; acquire-then-immediately-protect leases with independent release tracking; recheck cancellation before dispatch and propagate a deadline into the worker. Then REPAIR -> RETEST -> new exact-head review. These findings are NOT closed at 5b5697a.

## Protected mutation interface obtained (Codex, advanced checkpoint)

Branch `codex/protected-mutation-test-only-20261213` in `4citeB4U/Leeway-Runtime-Fabric`, head `f5e85968e4fcf53f41da0712773c564535d462cd` (published 2026-12-14). Earlier reported hash `d2fc3fe7...` is not present on GitHub; the published bundle is the current dependency.

Immutable bundle hashes:
- `protected-mutation-authority.mjs` `0D31F4511FAF0F194194CA87722553DDE70A06DD74DAD3464A7068114DDDF35B`
- `protected-mutation-authority.test.mjs` `497F2B0A098D8229A207C11629E3925E77AA7F56D37257EDDF29DC7E9E1D573C`
- `persistent-test-only-authority.mjs` `8FE4E85A1CED2A33C5D740F0594714343598F32826F43051F95F279513FEEAB4`
- `persistent-test-only-authority.test.mjs` `CCD654B6F79C300DE87E3C7E3C967D0F15D94EF1FD4037F04114BD7D8E06F415`
- `VS-CODE-HANDOFF.md` `E9B13DD242EA58DAA2586774BC1EA8732798CF21AC5933CA1C0EBA9FA4FA1385`

Interfaces: `createTestOnlyAuthority({ownerId, issuerId})` -> `issue`, `verifyLease(envelope, expected, now)`, `consume(envelope, expected, now)`, `revoke(leaseId)`. `createPersistentTestOnlyAuthority({storePath, ownerId, issuerId})` adds `release(leaseId)` with exclusive lock, atomic replacement and restart-readable state. Bound fields: ownerId, issuerId, tenantId, ecosystemId, missionId, workId, operation, targetResource, providerId, databaseIdentity, sourceRevision, sourceDigest, preStateDigest, maintenanceAction, permittedRestart, rollbackScope, fenceToken, issuedAt, expiresAt, replay/revocation policy and verification obligations. Transitions: ABSENT -> ACTIVE -> CONSUMED -> RELEASED; ACTIVE -> REVOKED; expiry denies. Classification `TEST_ONLY_NOT_PRODUCTION`; 8/8 combined. No production key, token, live binding or Continuum mutation path. Consumer compatibility NOT_STARTED; no competing issuer created.

## Independence and merge status

Independent exact-head qualification for 5b5697a is outstanding. Evidence harness: `tools/Invoke-LceIndependentVerification.ps1` on branch `opencode/independent-verification-harness-20261214`. PR #34 is OPEN, not merged; repository rules require approval from someone other than the last pusher and a `governance` status check that has not reported. No bypass, fabricated approval or Veritas PASS was produced.