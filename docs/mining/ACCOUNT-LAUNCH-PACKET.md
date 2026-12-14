# LeeWay Mining — account launch packet

Status: `PREPARED_FOR_CREATOR_HANDOFF`. This packet is a ready-to-use sequence, not an account application and not a provider instruction. It contains no credentials, identity documents, payout addresses, bank details, API keys, or wallet material.

## Account map

| Service | Intended role | Current state | Creator-only boundary |
| --- | --- | --- | --- |
| [Braiins Pool](https://pool.braiins.com/) | Proposed Bitcoin production-pool interface | `PREPARED_NOT_CREATED` | account name, business email, password, email confirmation, 2FA, payout configuration |
| [unMineable](https://unmineable.com/) | Proposed non-production LCE network qualification candidate | `PREPARED_NOT_CREATED` | current eligibility, account/payout identity, any worker connection, terms and security settings |
| [Kraken Business](https://www.kraken.com/sign-up) | Proposed business settlement interface | `PREPARED_NOT_CREATED` | account creation, KYB, identity documents, agreements, MFA, bank/wallet/payout and any financial action |

No service is selected, connected, funded, or authorized for production. The future live target is a regulated sequence: `account ready → LCE adapter qualified → one scoped promotion → independent evidence → next scoped promotion`.

## Creator handoff checklist

### 1. Braiins Pool

The Creator should open the official pool site and create the account directly. Braiins says the basic registration uses an account name, email address, password and email confirmation; it also supports 2FA and a payout setup lock. Keep the pool account dedicated to LeeWay Industries.

Immediately after the account is created, before any worker or payout setup:

1. Enable U2F/passkey or authenticator-based 2FA.
2. Record the account name in the Creator’s approved password manager; do not store it in the LeeWay repository.
3. Enable the payout setup lock.
4. Create only a read-only access profile for future monitoring, if that feature is needed and the Creator expressly approves it.
5. Do **not** set a payout address or worker connection yet.

### 2. unMineable

Treat this service only as a later non-production qualification candidate. Before registering or entering any payout identity, confirm live SHA-256 availability, TLS settings, current terms, minimum thresholds, and whether the service’s account structure is suitable for a LeeWay Industries business workflow. Do not send work or set a payout currency until the LCE adapter and promotion gate are green.

### 3. Kraken Business

Create a new, separate Business account—never convert or reuse a personal account. Kraken’s current public materials say Business accounts are for business entities and require a business bank account and business-owned wallet for related transfers. Prepare, but do not upload until the Creator is present:

- legal entity name, registration number/date, registered and operating address;
- formation document;
- share registry or ownership evidence when applicable;
- operating-address proof;
- government ID, proof of residence and any required personal verification for each beneficial owner and account accessor;
- a business-bank record under the company name;
- a business description that does not claim unverified hashrate or revenue.

After verification—not before—create an Organization only if it is still useful. Set its sign-in policy to `Passkey only` where practical. The Creator remains the sole Owner. Any later LeeWay observer receives only the narrowest read-only access.

## Security baseline that is safe now

- Separate, unique passwords for every provider, stored only in the Creator’s password manager.
- MFA/passkey protection before any financial configuration.
- No payout address, bank link, transfer route, trading permission, withdrawal permission, or API key during initial setup.
- Do not create subaccounts, shared profiles, or organization members until the Creator decides the exact least-privilege role.
- Do not attach a wallet or choose an automated conversion route.
- Preserve provider audit history and confirmation emails outside source control.

## Controlled activation sequence

When accounts are ready, do **not** turn everything on at once.

1. Inspect the genuine LCE SHA-256d export and bind the native adapter.
2. Independently qualify that adapter on a bounded workload.
3. Obtain the Formula, Runtime, Veritas PRE/POST, Receipt and Learning evidence chain.
4. Issue one scoped Creator grant for `CONNECT_POOL` only.
5. Verify the secure connection and stop for evidence readback.
6. Issue a separate scoped Creator grant for `SUBMIT_SHARE` only.
7. Verify a pool-accepted share and credited earning.
8. Use a separate settlement authorization for any deposit, conversion, sale, payout, transfer or withdrawal.

The code enforces this separation. The account preparation is ready; production authority remains intentionally unissued until real evidence exists.
