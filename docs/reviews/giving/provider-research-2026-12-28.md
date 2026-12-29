# Online giving providers — research for Ghana (2026-12-28)

**Status: research for decision X12. No provider has been selected, no account
opened, no credential configured, no payment taken.** This paper extends
[`payment-provider-evaluation.md`](./payment-provider-evaluation.md) with
current published terms checked on 2026-12-28. Every fee below must be
confirmed in writing with the chosen provider before the church relies on it —
published rates change, differ by account type, and may exclude taxes.

Requirement set: MTN MoMo + Telecel Cash + AT Money, Visa/Mastercard for
diaspora givers, hosted checkout (no card/MoMo credentials on OECI servers),
server-side verification + signed webhooks, idempotent callbacks, refunds with
an audit trail, test mode for a full sandbox run, settlement only to a
church-controlled account in the church's registered name, and a provider
licensed/authorised for payment processing in Ghana.

## 1. Paystack (preferred candidate in the existing evaluation — X12 open)

- **Methods:** MTN, Telecel and AT Money Mobile Money; Visa/Mastercard (and
  Verve); bank transfer channels exist. Hosted checkout returns an
  `authorization_url`; the donor approves on Paystack's page and by wallet PIN
  on their phone.
- **Published Ghana pricing:** ~1.95% per local transaction (MoMo and cards),
  ~1.95% for international cards settled in cedis, **no setup or monthly fee**;
  payout to a MoMo wallet ~GH₵1 and to a bank account ~GH₵8 per payout, with
  next-working-day (T+1) settlement.<sup>[1](#sources)</sup>
- **Merchant verification:** free to open an account and to build/test before
  verification. A *Starter* account needs ID + TIN + a personal payout account
  in the same name and stops at GH₵30,000 lifetime collections; a *Registered*
  account needs Registrar of Companies papers and a corporate bank/MoMo account
  **in the business's registered name**, with no collection limit. For OECI the
  Registered route (or the account-manager equivalent for a church/charity) is
  the one that matches decision X13 — settlement to a personal wallet is not
  acceptable.<sup>[2](#sources)</sup><sup>[3](#sources)</sup>
- **Test mode:** the `sk_test_…` key *is* the sandbox (same API host, test
  dashboard, test MoMo numbers/cards that complete without moving money). Live
  keys (`sk_live_…`) are gated in OECI code behind a separate owner switch.<sup>[4](#sources)</sup>
- **Verification & webhooks:** `GET /transaction/verify/:reference` returns the
  authoritative status/amount/currency/fees. Webhooks are signed two ways —
  legacy `x-paystack-signature` (HMAC-SHA512 of the raw body with the secret
  key) and the current `Paystack-Signature` (`t=…,v1=keyid:hex`, HMAC-SHA512
  over `{timestamp}.{rawBody}` with a `whsec_…` signing secret, 300-second
  replay window). Live deliveries retry every 3 minutes initially, then hourly
  for 72 hours.<sup>[5](#sources)</sup><sup>[6](#sources)</sup>
- **Free integration option:** yes — account creation and test mode are free;
  the cost is only the per-transaction percentage plus payout fees once live.

## 2. Flutterwave (implemented alternative adapter)

- **Methods:** Ghana Mobile Money (MTN, Telecel, AirtelTigo/AT) via mobile-money
  charges or hosted checkout `payment_options`, plus Visa/Mastercard.<sup>[7](#sources)</sup>
- **Published Ghana pricing (figures differ between Flutterwave's own pages —
  confirm in writing):** the Ghana help centre lists local cards at 2.3%,
  MTN/AT MoMo at 1.85% and Telecel MoMo at 2.2%, international cards 4.8%,
  MoMo payouts GH₵2/10/12 by band and bank payouts GH₵10;<sup>[8](#sources)</sup>
  the public pricing page lists 2.6% local cards, 2% MoMo/bank transfer, 4.8%
  international cards, bank transfer GH₵10 / MoMo payout 1.5%, excluding
  VAT.<sup>[9](#sources)</sup> Local settlement ~24 hours; foreign up to 5 days.
- **Merchant verification:** Ghana accounts require ID, incorporation
  documents, directors' details, a verifiable website URL and a corporate bank
  account (category-dependent), plus estimated monthly sales.<sup>[8](#sources)</sup>
- **Verification & webhooks:** verify with `GET /v3/transactions/{id}/verify`
  and match `tx_ref`, amount, currency and status before fulfilling. Webhooks
  (v3) carry a `verif-hash` header equal to a merchant-chosen secret hash —
  it proves knowledge of the secret but does not sign the body, so mandatory
  re-verification matters even more; retries 3× at 30-minute intervals when
  enabled.<sup>[10](#sources)</sup>
- **Test mode:** test keys (`FLWSECK_TEST-…`); Ghana MoMo test charges
  auto-authorise after a few seconds.<sup>[7](#sources)</sup>
- **Free integration option:** yes — no setup/monthly fee published; cost is
  per-transaction plus payout fees.

## 3. Hubtel (Ghanaian gateway — not adapter-implemented in this workspace)

- **Methods:** MTN MoMo, Telecel Cash, AT Money, G-Money/GhQR, Visa/Mastercard
  through hosted checkout or its Sales/Checkout API; Ghanaian company, Bank of
  Ghana licensed, PCI DSS certified per published material.<sup>[11](#sources)</sup>
- **Published pricing:** ~1.95% on MTN MoMo/Telecel/ cards, 2.5% on AT Money in
  the earlier evaluation; a later review lists 1.95% MoMo, 2.90% Ghana cards,
  3.50% international cards and a possible one-time GH₵200 API integration fee
  (waived on payment links) — **secondary-source figures; confirm directly**.<sup>[12](#sources)</sup>
- **Setup friction specific to Hubtel:** a verified merchant account is required
  before integration; API ID/key + merchant (collection) account number are
  issued per service; callbacks must be public HTTPS; and Hubtel asks merchants
  to whitelist static server IPs (max four) for the transaction-status endpoint,
  which is awkward behind serverless hosting with rotating egress IPs.<sup>[13](#sources)</sup>
- **Verification & webhooks:** status check endpoint keyed by merchant account
  + client reference (`Paid`/`Unpaid`/`Refunded`); JSON callbacks to
  primary/secondary URLs with a 200 acknowledgement; idempotency must be
  implemented by the merchant.<sup>[13](#sources)</sup><sup>[14](#sources)</sup>
- **Free integration option:** checkout/payment-link flows may avoid the
  integration fee; the API route's fee needs written confirmation.

## 4. MTN MoMo direct (Collection API) — MoMo-only route

- **What it is:** MTN's partner Collection product credits a dedicated MoMo
  collections account; funds can be liquidated to a linked bank account;
  statements come from the partner portal (three months). Published schedule:
  **2% per transaction, negotiable, no per-API-call cost**, charged to the
  collections account.<sup>[15](#sources)</sup>
- **Requirements:** legally registered Ghanaian business, MTN merchant MoMo
  account, business documents/TIN/bank account/authorised signatories, sandbox
  access via the MoMo developer portal, then production approval. Each of
  Collections/Disbursements/Transfers is separate configuration.<sup>[16](#sources)</sup>
- **Limits:** MTN wallets only — no Telecel/AT, no cards, no diaspora card
  giving. Settlement into the collections wallet is near-instant (no T+1
  batch), which simplifies reconciliation to MTN references — but OECI would
  own the whole callback/verification surface and a second channel for
  everything else.<sup>[17](#sources)</sup>

## 5. Comparison for OECI's decision

| | Paystack | Flutterwave | Hubtel | MTN direct |
|---|---|---|---|---|
| MTN / Telecel / AT MoMo | Yes | Yes | Yes (+GhQR) | MTN only |
| Cards (Visa/Mastercard) | Yes | Yes | Yes | No |
| Published local MoMo fee | ~1.95% | 1.85–2.2% (pages differ) | ~1.95% | 2% (negotiable) |
| International cards | ~1.95%, settled GHS | 4.8% | ~3.5% (secondary source) | n/a |
| Setup / monthly | None published | None published | Possibly GH₵200 API fee (confirm) | None published |
| Settlement | T+1, bank or MoMo | ~24h local | Hourly aggregation sweep (min. applies) | Instant to collections wallet |
| Test mode | Test keys, full simulation | Test keys, MoMo auto-authorise | Test/test-mode flows via support | Developer-portal sandbox |
| Webhook auth | HMAC-SHA512 (two schemes), timestamped option | `verif-hash` shared secret (v3) | Callback + status-check API | Partner callbacks (own handling) |
| Server verification | `/transaction/verify/:ref` | `/transactions/{id}/verify` | Status endpoint (IP whitelist ask) | Transaction status APIs |
| Fit notes | Lowest friction for this codebase; Registered account matches X13 | Strong alternate; confirm which fee table applies | Local depth; IP-whitelist friction on serverless | Only if MoMo-only were acceptable — it is not |

## 6. Recommendation (for the owner's X12 decision — not acted on)

Paystack remains the best-supported candidate to take into the written
confirmation conversation: published 1.95% across MoMo and cards with cedi
settlement for international cards, free test mode identical to live, and the
timestamped `Paystack-Signature` scheme this codebase now verifies. Flutterwave
is implemented behind the same interface as a genuine alternative, so switching
the decision later costs configuration, not a rewrite. Hubtel is credible where
GhQR breadth matters but its status-check IP-whitelisting is a poor fit for
serverless hosting. Direct MTN cannot cover Telecel/AT or cards.

**No account should be created until the church answers, in writing:** provider
onboarding a church under its registered name; same-name merchant/settlement
accounts; any charity rate; refund/chargeback handling (including MoMo reversal
without a provider receipt); partial refunds; rate limits; data-processing
terms and data location; and exit/migration of in-flight payments. Costed
example at published rates: a GH₵150 gift costs ~GH₵2.93 at 1.95% (plus a
GH₵1–8 payout fee when swept); the same gift on Flutterwave MoMo at 1.85% is
~GH₵2.78 before payout fees. Neither figure is a quotation.

## Sources

1. Paystack Ghana pricing as summarised in an independent 2026 guide (1.95%
   local/international, no setup/monthly fee, T+1 settlement, payout fees):
   https://dwomohbuild.com/blog/accept-mobile-money-payments-on-your-website-ghana
2. Paystack account types, limits and same-name payout rules (Ghana):
   https://www.maxmegroup.com/learn/open-paystack-account-ghana and
   https://support.paystack.com/en/articles/2125314
3. Paystack Ghana compliance documents for Starter/Registered businesses:
   https://support2.paystack.com/hc/en-us/articles/7431890308380
4. Paystack test mode semantics (keys select the mode; test MoMo details):
   https://metatrondev.com/payments/guides/paystack-checkout
5. Paystack webhooks documentation (Paystack-Signature algorithm, retries):
   https://paystack.com/docs/v2/developer-tools/integration/webhooks
6. Paystack legacy webhook documentation (x-paystack-signature, IP list):
   https://paystack.com/docs/payments/webhooks/
7. Flutterwave Ghana Mobile Money developer documentation (charges flow, test
   auto-authorisation): https://developer.flutterwave.com/docs/ghana
8. Flutterwave Ghana help centre (fee table, account requirements, settlement):
   https://flutterwave.com/us/support/general/heres-all-you-need-to-know-about-operating-a-flutterwave-account-in-ghana
9. Flutterwave Ghana pricing page: https://flutterwave.com/gh/pricing
10. Flutterwave webhooks documentation (`verif-hash`, verify-before-fulfil):
    https://developer.flutterwave.com/docs/webhooks
11. Hubtel online checkout developer documentation:
    https://businessdocs-developers.hubtel.com/reference/checkout
12. Hubtel fees review (secondary source — confirm before relying on it):
    https://www.jbklutse.com/hubtel-review-ghana/
13. Hubtel Online Checkout API guide (merchant account, keys, IP whitelisting,
    status check): https://news.hubtel.com/hubtel-mobile-money-checkout-developer-guide/
14. Bank of Ghana licensing categories and PSP routes (context):
    https://paymentbrief.com/markets/ghana
15. MTN Ghana Collection product details and fee schedule (2%, negotiable):
    https://momodeveloper.mtn.com/Ghana_Collection_productDetails
16. MTN MoMo API onboarding overview (merchant account, sandbox, approval):
    https://accrastreetjournal.com/2025/12/22/how-to-use-mtn-mobile-money-api-for-business-in-ghana/
17. Ghana MoMo/GhIPSS interoperability context:
    https://paymentbrief.com/articles/ghana-mobile-money-ghipss-operator-guide/
