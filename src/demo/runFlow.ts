// Offline demo of the full BadgeGate flow with in-memory adapters.
// Run: node src/demo/runFlow.ts
// Scenario A: verified seller + within policy  → payment settles.
// Scenario B: revoked seller badge             → rejected at the badge gate.
// Scenario C: amount above the per-tx cap      → rejected by the policy guard.
// The live testnet wiring swaps the fakes for McpRegistryClient + the
// web-sdk payer; the decision logic is identical.

import { AuditTrail } from "../core/audit.ts";
import { InMemoryPolicyLedger, PolicyGuard, type Policy } from "../core/policy.ts";
import type { PaymentRequirements } from "../core/x402.ts";
import { buildDemoAgent, FakeRegistryClient } from "../adapters/inMemory.ts";
import { InMemoryTxStatusProvider } from "../adapters/txStatus.ts";
import { BadgeVerifier } from "../services/badgeVerifier.ts";
import { Facilitator } from "../services/facilitator.ts";
import { SelfHostedVerifyPayRail } from "../services/paymentRail.ts";
import { BuyerFlow } from "../services/buyerFlow.ts";

const SELLER_BADGE = "JyP9TtQC3HCNrTYR3sc2T"; // real testnet badge shape (token 0)
const SELLER_OWNER = "3dt3UMPzRASZndjmKpSWgCP2HhmoxZrgs8FDPtZjNHZzj13hhB";
const PAYER = "4PayerAccount1111111111111111111111111111111";

function makeWorld(sellerStatus: "Active" | "Revoked") {
  const registry = new FakeRegistryClient();
  const { agent, cardBytes } = buildDemoAgent({
    badge: SELLER_BADGE,
    tokenId: "0",
    ownerAccount: SELLER_OWNER,
    agentUri: "https://seller.example/.well-known/agent-card.json",
    status: sellerStatus,
  });
  registry.agents.set("0", agent);
  registry.badges.set(SELLER_BADGE, {
    contract: { index: 12802, subindex: 0 },
    tokenId: "0",
  });
  const verifier = new BadgeVerifier(
    registry,
    [{ index: 12802, subindex: 0 }],
    async () => cardBytes,
  );
  const policy: Policy = {
    version: 1,
    network: "testnet",
    allowedAssets: ["CCD"],
    counterpartyAllowlist: [SELLER_BADGE],
    perTxCapMicro: 100_000_000,
    dailyCapMicro: 500_000_000,
    challengeTtlSeconds: 300,
  };
  const guard = new PolicyGuard(policy, new InMemoryPolicyLedger());
  const txs = new InMemoryTxStatusProvider();
  const facilitator = new Facilitator(txs);
  let n = 0;
  const rail = new SelfHostedVerifyPayRail(async (req, payerAccount) => {
    const txHash = `demo-tx-${++n}`;
    txs.set(txHash, {
      status: "finalized",
      amountMicro: req.amountMicro,
      recipient: req.payTo,
      sender: payerAccount,
      asset: req.asset,
    });
    return txHash;
  }, facilitator);
  const audit = new AuditTrail();
  const flow = new BuyerFlow(verifier, guard, rail, audit);
  return { flow, facilitator, audit };
}

function quote(amountMicro: number, challengeId: string): PaymentRequirements {
  const now = Date.now();
  return {
    scheme: "concordium-verify-pay",
    network: "testnet",
    asset: "CCD",
    amountMicro,
    payTo: SELLER_OWNER,
    resource: "GET /data/report",
    challengeId,
    issuedAt: now,
    expiresAt: now + 300_000,
  };
}

const a = makeWorld("Active");
const qa = quote(2_000_000, "chal-A");
a.facilitator.issue(qa);
console.log("A:", await a.flow.buy({
  requirements: qa,
  payeeBadge: SELLER_BADGE,
  payerBadge: null,
  payerAccount: PAYER,
}));

const b = makeWorld("Revoked");
console.log("B:", await b.flow.buy({
  requirements: quote(2_000_000, "chal-B"),
  payeeBadge: SELLER_BADGE,
  payerBadge: null,
  payerAccount: PAYER,
}));

const c = makeWorld("Active");
const qc = quote(200_000_000, "chal-C");
c.facilitator.issue(qc);
console.log("C:", await c.flow.buy({
  requirements: qc,
  payeeBadge: SELLER_BADGE,
  payerBadge: null,
  payerAccount: PAYER,
}));

console.log("\nAudit trail (scenario A):");
for (const r of a.audit.all())
  console.log(` #${r.id} ${r.type} reason=${r.decisionReason} hash=${r.recordHash.slice(0, 12)}…`);
console.log("chain verify (A):", a.audit.verify() === -1 ? "OK" : "BROKEN");
