# Go-live plan (mainnet) — draft for the submission package

BadgeGate Pay is built and demoed on Concordium **testnet**. Going live:

1. **Identity** — the person behind each agent completes one verification
   with an independent Identity Provider; agents register in the mainnet
   CIS-8004 registry (`<10082,0>`) and CIS-8 (`<10081,0>`), with Agent Cards
   hosted byte-exact and hashes anchored via `setAgentURI`. Agent Registry
   registration runs on sponsored transactions, so operators do not need to
   acquire CCD to register.
2. **Payments** — x402 Verify & Pay with a production facilitator; payment
   asset moves from testnet CCD to a mainnet PLT (stablecoin) once the
   programme publishes the supported token; the `PaymentRail` interface and
   `config/payment.json` make this a configuration change, not a rewrite.
3. **Sponsor economics** — the Protocol 10 sponsor pays ±€0.01 CCD per
   transaction; the sponsor service ships with per-payload allowlists
   (recipient + amount locked in the signed payload), rate limits, 5-minute
   expiry, a small hot balance and balance monitoring/alerting, plus a daily
   sponsor budget cap in the policy.
4. **Policy as a product** — marketplaces and API sellers run BadgeGate as a
   pre-payment check (MCP tool or REST): badge verdict + policy decision +
   audit record per counterparty, priced per check or by subscription.
5. **Hardening before real money** — direct chain reads via the web-sdk as
   a fallback to the hosted MCP (429 backoff already implemented), audit
   anchor batching, key rotation for the sponsor, and a published incident
   process for revoked badges.
6. **Users** — first targets are agent marketplaces and paid API/data
   sellers who today accept unknown agents blind; BadgeGate gives them a
   verified-human counterparty check and an accountability trail that also
   supports EU AI Act record-keeping.
