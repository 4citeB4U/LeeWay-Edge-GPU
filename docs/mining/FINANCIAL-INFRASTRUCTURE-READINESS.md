# LeeWay Mining Division — financial infrastructure readiness

Status: `APPLICATIONS_PREPARED_NOT_SUBMITTED`. Financial authority remains Creator-exclusive. New commitment ceiling: `$0`. No purchase, transfer, payout address, private key, API credential, trade, conversion, pool connection or mining activation is authorized by this document.

## Foundry USA Pool

Official application surfaces inspected on 2026-12-01:

- Pool information: `https://foundrydigital.com/foundry-usa-pool-3/`
- Pool portal: `https://pool.foundrydigital.com/`

The public Join the Pool intake requires:

1. Business email.
2. Company name.
3. Applicant first and last name.
4. Company primary location.
5. Brief company description.
6. Current hashrate selection: `0 - 100 PH` or `100+ PH`.
7. Payout-model interest: `FPPS`, `PPLNS`, or `Not sure yet`.
8. A message to the Foundry team.

Foundry states that every pool member undergoes KYC/KYB and AML review. Its public intake page does not enumerate the complete document packet, so the exact Foundry documents remain `CONFIRM_DURING_ONBOARDING`; do not assume Coinbase's checklist is interchangeable.

Prepared, unsent message:

> LeeWay Mining is a business division of LeeWay Industries focused on cryptocurrency mining, computational resource management, digital asset custody, and Bitcoin-to-USD settlement. We are developing five continuously operating LeeWay software-compute groups with a combined 100 PH/s engineering target; this is planned capacity, not verified operating capacity. We seek a software-compatible Bitcoin pool connection, the current KYB/KYC document checklist, API and monitoring documentation, and guidance on FPPS versus PPLNS for a development-stage U.S. business. Financial operations and payouts remain under the direct authority of LeeWay Industries' authorized owner.

Security configuration plan after approval, each requiring Creator participation where credentials or financial settings are involved:

- Enroll MFA for the Owner.
- Keep Owner access exclusive to the Creator.
- Use Technician for operational hashrate/worker monitoring where appropriate.
- Use the narrowest read-only Financial API Key or viewer capability for LeeWay monitoring; never store it in source control.
- Enable approval thresholds before adding users or changing financial settings.
- Use Foundry payout-address whitelisting; adding or changing a BTC address is a separate Creator-authorized financial action.
- Preserve audit-log readback for authentication, approvals, payout settings, users and credential lifecycle events.

## Coinbase Business

Official application surfaces inspected on 2026-12-01:

- Product and signup: `https://www.coinbase.com/business`
- Application requirements: `https://help.coinbase.com/en/coinbase/other-topics/business/application-requirements`

Coinbase requires a separate business account email that is not linked to an existing Coinbase account. Current public eligibility states U.S. and Singapore C Corporations and LLCs; the legal entity form and jurisdiction must be confirmed before continuing.

Prepare these items exactly as they appear on the legal entity records:

1. Valid color government ID for the applicant, control person and every beneficial owner with more than 25% ownership: driver's license or national ID front and back, or full passport signature/photo page.
2. Official filed formation document with state stamp or seal: Certificate of Incorporation or Articles of Organization for an LLC.
3. Full, unredacted business bank statement issued within the last 90 days, on bank letterhead, with a matching legal entity name and business address and a full month of transaction activity. Coinbase publishes a limited exception for businesses incorporated 12 months or less.
4. EIN or equivalent tax identification matching the legal entity.
5. W-9 completed and electronically signed in the application when applicable.
6. A specific business description covering what LeeWay Mining does, how it expects to make money, and its customers.
7. Legal entity name, address, industry, ownership structure and control-person information.
8. Potential additional source-of-funds/source-of-wealth evidence if requested during review.

Prepared business description:

> LeeWay Mining is a business division of LeeWay Industries developing continuously operating, software-defined computational infrastructure for Bitcoin SHA-256d mining, computational resource management, digital asset custody, and Bitcoin-to-USD settlement. Revenue is intended to come from valid Bitcoin mining rewards after technical qualification and production authorization. The initial engineering target is 100 PH/s across five logical software-compute groups; no operating capacity or revenue is currently claimed. Treasury custody and cryptocurrency sales remain under the direct authority of LeeWay Industries' authorized owner.

Security configuration plan after account approval:

- Keep the single Coinbase Business Owner role under Creator control.
- Use a unique business password; the assistant never receives or stores it.
- Configure two strong 2FA methods, preferably two security keys or a passkey plus a security-key backup; SMS is not the primary control.
- Turn on address allowlisting before any withdrawal workflow; new addresses have a security delay.
- Use Coinbase Business Viewer for read-only ecosystem monitoring when sufficient.
- Do not create CDP/API keys until the Creator approves the exact scope; persistent-key creation requires a separate confirmation.
- Keep trading, conversion, transfers, bank linking and automated liquidation disabled until individually authorized.

## LeeWay monitoring boundary

`mining/p100-financial-monitoring.mjs` exposes status metadata only. It rejects credential-like or unknown provider fields, carries a `$0` commitment ceiling, and authorizes no purchases, transfers, trades, payouts or mining. Future integrations should ingest Foundry worker/share/earnings/payout status and Coinbase deposit/balance/settlement activity through the narrowest available read-only role or API. Credentials must live in an authorized secret store and may never be committed to this repository or placed in receipts.

## Creator participation gates

Pause and hand control to the Creator for:

- Business email creation or entry.
- Password, CAPTCHA, OTP, passkey, security key or MFA enrollment.
- Identity/KYB document upload and W-9 signature.
- Account creation submission or financial agreements.
- Bank linking, payout-address entry or allowlisting.
- API key or personal-access-token creation.
- Any purchase, fee, transfer, conversion, withdrawal, pool activation or mining activation.
