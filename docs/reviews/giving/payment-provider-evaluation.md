# Online giving — payment provider evaluation (working paper)

**Status: working paper for a decision the church must take, not a recommendation acted
on.** No account was opened, no service purchased, no credential configured, no donation
taken. This document exists so the choice can be made on facts rather than on which name is
best known.

Requirement: **GIV1**. Decisions: **X12** (provider), **X13** (merchant account and
settlement destination).

**Proposed direction, 21 December 2026 — awaiting confirmation:** Paystack is the
**preferred candidate for evaluation**, not an approved or activated provider, and nothing in
this paper is relied on until church eligibility, fees, settlement, refunds and disputes are
confirmed in writing. General Giving only at launch (X14), Ghanaian payments in GHS only (X18),
the receipt wording proposed with no tax claim and retention still open (X17), and settlement
to a church-controlled account in the registered name awaiting the church's written
confirmation (X13). **No account is to be created at this stage.**

---

## 1. What has to be true before any provider is acceptable

| # | Requirement | Why |
|---|---|---|
| 1 | Accepts **MTN MoMo**, Telecel Cash and AT Money in Ghana | These are how most of the congregation gives |
| 2 | Accepts **Visa and Mastercard** for those who prefer a card | Needed for diaspora and for donors without a wallet |
| 3 | Onboards a **Ghanaian church** under its own registered name | The church must own the merchant account, not an individual |
| 4 | Settles to a **church-controlled** bank or MoMo account whose name the church approves | No settlement to a personal wallet, ever |
| 5 | Offers **hosted checkout** or a redirect flow | Keeps card and wallet credentials out of OECI's servers entirely |
| 6 | Provides **server-side verification** (verify endpoint) *and* **signed webhooks** | A browser redirect is not proof of payment |
| 7 | Supports **idempotent** handling of repeated callbacks | A retry must not create a second payment or receipt |
| 8 | Handles **refunds and disputes** with a recorded trail | Donors change their minds; mistakes happen |
| 9 | Has usable **API documentation, test mode and support in Ghana** | The church will not have a developer on call at 9 pm |
| 10 | Is licensed by the **Bank of Ghana** | Handling money without a licence is not a shortcut worth taking |

## 2. The shortlist

Three gateways are commonly used by Ghanaian merchants. The figures below are **published
rates as at late 2026**, gathered from the providers' own pricing/support pages and one
independent comparison. They are a starting point for the contract conversation, not a
quotation — fees change, exclude VAT in places, and may differ for a charity.

| | Paystack | Hubtel | Flutterwave |
|---|---|---|---|
| Ghanaian MoMo | MTN, Telecel, AT Money | MTN, Telecel, AT Money, G-Money, GHQR | MTN, Telecel, AT Money |
| Cards | Visa, Mastercard, Verve | Visa, Mastercard (3-D Secure) | Visa, Mastercard |
| Published local rate | ~1.95% (MoMo and cards), no setup or monthly fee | 1.95% on MTN MoMo, Telecel Cash and Visa/Mastercard; 2.5% on AT Money | 2.6% local cards; 2% MoMo |
| International cards | ~1.95%, charged and settled in cedis by default | Not published on its fee page | 4.8% |
| Settlement | Next working day to bank or MoMo wallet; payout fees per transfer | Hourly aggregation, sweep to bank (min GHS 500) or wallet | Local within ~24 hours; foreign up to 5 days |
| Refunds | Documented; card chargeback window handled by the provider | Documented | Card refunds 3–15 business days; MoMo 1–7 hours |
| Integration | Hosted checkout, REST API, signed webhooks, test mode | Checkout + Sales API, webhooks | Checkout, API, webhooks |
| Standing | Widely used in Ghana; international parent | Ghanaian company, operating since 2005, Bank of Ghana licensed, PCI DSS | Widely used across Africa; Bank of Ghana licensed |

**Sources** (checked December 2026): Flutterwave's own Ghana pricing and support pages;
Hubtel's developer documentation and fee page; Paystack's Ghana pricing as reported by two
independent write-ups; Bank of Ghana licensing as reported in the same material. **Every
figure must be confirmed in writing with the chosen provider before the church relies on it.**

## 3. What public sources cannot settle

These must be asked directly, and the answers recorded before X12 is decided:

1. Will the provider onboard a **church** as a merchant, and under what category?
2. Does the merchant account, the settlement account and the KYC documents all have to
   carry the **same registered name** — and can that name be
   "OVERCOMERS EMBASSY CHURCH INTERNATIONAL"?
3. Is there a **charity or non-profit rate**, and what evidence does it require?
4. How are **donation refunds** and **MoMo reversals** handled when the donor has no
   receipt from the provider?
5. What is the **chargeback** process, and who represents the church in a dispute?
6. Are **partial refunds** supported, and how do they appear in settlement reports?
7. What are the **rate limits** on verification calls, and is there a sandbox that
   simulates MoMo failure and timeout?
8. What is the **data processing agreement**, and where is donor data stored?
9. What happens to **in-flight payments** if the church changes provider?

## 4. The security architecture any provider must fit

These are OECI's rules, not the provider's features. They apply whichever gateway is chosen.

```
donor → OECI giving page → server creates a pending donation with our own reference
      → hosted checkout (provider's page; no card or wallet credential touches OECI)
      → donor approves on phone / card 3-D Secure
      → provider redirects back  ──►  the redirect is treated as a HINT only
      → provider webhook (signature verified) ──►  server verifies with provider API
      → only then: donation marked paid, receipt number issued, receipt email queued
```

| Rule | Consequence in the design |
|---|---|
| No raw card number, CVV, PIN or MoMo credential is ever collected or stored | Hosted checkout or redirect only; no card fields in OECI forms |
| A redirect, a screenshot or a client-side callback is never proof of payment | Status changes only from a server-side verification result |
| Webhooks are authenticated | Signature verified against the provider's secret before parsing |
| Processing is idempotent | Our donation reference and the provider reference are unique keys; a repeated webhook updates nothing twice and never issues a second receipt |
| Secrets stay server-side | No key in the browser, none in git, none in a screenshot |
| Money state is append-only in effect | Each transition writes an audit row; corrections are new records, not overwrites |
| Receipts only after verification | A receipt exists only for a donation whose status is `paid`, set by verification |
| Reconciliation is explicit | Direct MoMo transfers are marked `awaiting_reconciliation` and only an administrator's decision can confirm them |

## 5. Direct Mobile Money stays, with honest language

The church's two published accounts must not disappear when online giving arrives:

| Network | Number | Registered name | Held for |
|---|---|---|---|
| MTN Mobile Money | 0244882105 | ROBERT DARKO FRIMPONG | Head Pastor |
| MTN Mobile Money | 0241062862 | OVERCOMERS EMBASSY CHURCH INTERNATIONAL | Church account |

A donor who sends directly to one of these gets an acknowledgement that says the transfer
will be confirmed by the church office — **not** a payment receipt — because OECI cannot
verify a wallet transfer it did not process. An administrator confirms it against the MTN
statement, and that decision is recorded with who made it and when.

## 6. Receipt content (agreed before any code)

Official name and branding · unique receipt number · transaction reference · payment date
· amount and currency · giving category · payment method · confirmed status · church
contact details · printable/downloadable PDF · emailed copy · a way to request it again.

**No tax language.** Nothing on the receipt or the page will say "tax-deductible", "tax
receipt" or imply a deduction unless the church's authorised representatives confirm the
legal position in writing and that confirmation is recorded in the tracker.

## 7. Data protection and retention

- Donor identity is private by default; no public donor list exists, and none will be
  built without an explicit, separate decision.
- Giving history is visible only to holders of the finance permission, and the audit log
  records who looked at what.
- Contact and pastoral information never travels through the giving pipeline.
- Retention: transaction and receipt records are kept for the period the church's advisers
  require; donor contact details beyond that are minimised. The exact period is a church
  decision (X17).

## 8. Decision gate

Nothing is built against a live provider until:

1. **X12** — the provider is chosen, with the answers to §3 written down.
2. **X13** — the church confirms the merchant account is in its own name and approves the
   settlement destination.
3. **X14** — the list of giving categories is approved.
4. **X17** — the receipt wording, numbering scheme and tax position are approved.
5. A **sandbox** run has passed the full matrix: success, pending, failure, timeout,
   duplicate webhook, refund, and a forged webhook rejected.

No account, credential, donation or purchase exists today. This paper is the whole of the
work at this stage.
