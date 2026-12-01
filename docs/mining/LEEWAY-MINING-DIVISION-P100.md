# LeeWay Mining Division — Project P100

Project P100 establishes a commercial engineering target of 100 PH/s: five independently scoped `LEEWAY-MINER-00N` groups targeting 20 PH/s each. It does not assert that the current LeeWay software CPU path has that capacity.

## Authority boundary

The LeeWay Formula governs admission and profitability. Runtime Fabric owns execution authorization. LDWMD owns active working memory. Continuum owns durable state. Independent Veritas must produce request-bound PRE and POST proofs before Receipt and Learning Ledger admission. This division does not replace any of those authorities.

## Execution boundary

The included SHA-256d implementation is a correctness reference and bounded host benchmark. It opens no network connection, stores no wallet key, connects to no mining pool, provisions no infrastructure and issues no production receipt. Commercial capacity requires authenticated LeeWay software-compute worker adapters backed by measured execution evidence.

## Qualification commands

```powershell
npm run test:mining
npm run qualify:p100
npm run start:p100
```

`qualify:p100` reports the local five-worker reference rate, its ratio to the 100 PH/s target, economic scenarios and the exact missing admission evidence. Its local CPU measurement is a bounded LeeWay software-compute observation, not a production-capacity claim.

The deployable cloud control plane is defined in `deploy/mining-p100/Dockerfile`. It remains online without a personal computer, publishes the five target worker slots and fails closed if asked to start mining before the authority and hardware gates pass.

The standalone service defaults to `http://127.0.0.1:18080`; container hosting maps that host port to container port `8080`. Economics are withheld until LeeWay's own measured efficiency is supplied; an industry hardware efficiency is never used as LeeWay's default. Any explicitly supplied scenario remains labeled `SCENARIO_NOT_LIVE_REVENUE`. A cloud deployment needs a Creator-approved provider and billing boundary; this repository does not silently create a paid account or infrastructure.

Financial-infrastructure application requirements, security staging and the zero-spend monitoring boundary are recorded in `docs/mining/FINANCIAL-INFRASTRUCTURE-READINESS.md`. The control plane publishes that bounded state at `/v1/p100/financial-readiness`; it accepts no credentials and authorizes no financial action.

## Production gates

1. Exact SHA-256d vectors pass.
2. Five worker identities remain isolated.
3. Each worker has measured PH/s and J/TH evidence.
4. Aggregate sustained capacity reaches at least 100 PH/s.
5. Profit remains positive after power, pool, hosting and uptime costs.
6. Runtime, Formula, Veritas, Receipt and Learning Ledger identifiers bind the same request and result.
7. A pool adapter, credentials and payout destination are separately authorized.
8. Independent production review admits the release.
