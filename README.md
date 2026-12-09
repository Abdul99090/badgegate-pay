# BadgeGate Pay

**A payment desk where agents only pay verified agents.**

Built for the Concordium Trusted Agents Hackathon (Encode Club), on
Concordium testnet. Before a paying agent releases any payment, BadgeGate:

1. **Checks the counterparty's "Verified by Concordium" badge** (CIS-8004
   Agent Registry) — fail-closed: registry must be trusted, agent must be
   Active, the Agent Card bytes *as served* must SHA-256-match the on-chain
   metadata hash, the card's badge extension must name this badge, and any
   CIS-8 external-key binding must be Active and owned by the agent owner.
2. **Applies a policy guard** — counterparty allowlist, per-transaction and
   daily caps (with headroom *reserved* at approval time so concurrent
   requests and retries cannot overspend), asset/network allowlist, quote
   expiry and anti-replay.
3. **Pays via x402 (Verify & Pay)** — the payer executes the payment
   transaction on-chain and presents the `txHash` in the `X-PAYMENT` header;
   the facilitator releases the resource only after the transaction is
   **finalized** and matches the quote exactly (recipient, amount, asset,
   payer). Fees can be sponsored (Protocol 10) so the payer never needs to
   hold CCD for gas.
4. **Writes everything to a hash-chained audit trail** — every badge check,
   policy decision and settlement, approvals *and* rejections — with the
   chain head anchored on-chain, so a human can later hold the agent
   accountable.

No valid badge, no deal. No policy pass, no signature. No finalized matching
transfer, no resource.

Testnet explorer: [testnet.ccdscan.io](https://testnet.ccdscan.io) — the
demo agents' registration transactions (CIS-8, CIS-8004, setAgentURI) are
submitted on Concordium testnet and verifiable there.

## Status (19 Nov 2026)

- Testnet registry addresses locked from the hosted MCP (`contract_info`):
  CIS-8004 `<12802,0>`, CIS-8 `<12801,0>` — see `config/testnet.json`.
- Core logic complete and tested offline (32 tests): badge parsing,
  policy guard, audit chain, badge verifier, facilitator, buyer flow,
  seller gateway.
- Live smoke test against the real testnet registry passes
  (`src/demo/liveSmoke.ts`): the verifier independently reaches the same
  verdict as the hosted checker, including failing closed on a real agent
  whose card URL is dead.
- Still unpublished by the programme (as of 19 Nov): a hosted x402
  facilitator endpoint/SDK and a testnet PLT token. BadgeGate therefore runs
  the facilitator **self-hosted** behind the `PaymentRail` interface (the
  documented Verify & Pay pattern), with the payment asset configurable
  (CCD default). A hosted mode drops in behind the same interface.
- Remaining to go live on testnet: the owner's wallet + identity steps and
  the three registration transactions per demo agent (human steps), then
  wiring the web-sdk payer/sponsor and the audit anchor transaction.

## Layout

```
config/    testnet addresses (Gate G1), payment asset, default policy
cards/     Agent Card drafts for the two demo agents (Buyer / Seller)
src/core/  types, Base58Check, badge, card hashing, policy guard, audit, x402
src/adapters/  hosted-MCP registry client, tx-status interface, in-memory fakes
src/services/  badge verifier, facilitator, payment rail, buyer flow, seller gateway
src/demo/  offline end-to-end demo + live testnet smoke test
tests/     node:test suites (no dependencies)
docs/      go-live plan
```

## Run

```bash
npm test                 # 32 tests, offline, no dependencies to install
node src/demo/runFlow.ts # offline demo: 1 settled payment + 2 rejections
node src/demo/liveSmoke.ts  # read-only checks against the live testnet registry
```

Requires Node ≥ 22 (TypeScript is executed via Node's built-in type
stripping; only erasable syntax is used). The only runtime dependency at
demo time will be `@concordium/web-sdk` ≥ 12 for the payer/sponsor wiring.

## Judging map

- **Identity depth** — the badge is a hard gate, verified independently
  (not just via the hosted checker), including card-hash and CIS-8 binding.
- **Registry** — both demo agents registered in CIS-8004 with ERC-8004 /
  A2A Agent Cards linked to their existing EVM addresses via CIS-8.
- **Payments** — x402 between agents with sponsored fees.
- **Accountability** — hash-chained audit trail of every decision, anchored
  on-chain; rejections are recorded too, which is the point of the gate.
