import { test } from "node:test";
import assert from "node:assert/strict";
import { AuditTrail } from "../src/core/audit.ts";
import { encodeHeader, type PaymentRequirements } from "../src/core/x402.ts";
import {
  InMemoryPolicyLedger,
  PolicyGuard,
  type Policy,
} from "../src/core/policy.ts";
import { buildDemoAgent, FakeRegistryClient } from "../src/adapters/inMemory.ts";
import { InMemoryTxStatusProvider } from "../src/adapters/txStatus.ts";
import { BadgeVerifier } from "../src/services/badgeVerifier.ts";
import { BuyerFlow } from "../src/services/buyerFlow.ts";
import { Facilitator } from "../src/services/facilitator.ts";
import { SelfHostedVerifyPayRail } from "../src/services/paymentRail.ts";
import { createSellerGateway } from "../src/services/sellerGateway.ts";

const BADGE = "JyP9TtQC3HCNrTYR3sc2T";
const OWNER = "3dt3UMPzRASZndjmKpSWgCP2HhmoxZrgs8FDPtZjNHZzj13hhB";
const PAYER = "payer-acct";

function makeFlow(sellerStatus: "Active" | "Revoked" = "Active") {
  const registry = new FakeRegistryClient();
  const { agent, cardBytes } = buildDemoAgent({
    badge: BADGE, tokenId: "0", ownerAccount: OWNER,
    agentUri: "https://seller.example/card.json", status: sellerStatus,
  });
  registry.agents.set("0", agent);
  registry.badges.set(BADGE, { contract: { index: 12802, subindex: 0 }, tokenId: "0" });
  const verifier = new BadgeVerifier(registry, [{ index: 12802, subindex: 0 }], async () => cardBytes);
  const policy: Policy = {
    version: 1, network: "testnet", allowedAssets: ["CCD"],
    counterpartyAllowlist: [BADGE], perTxCapMicro: 100_000_000,
    dailyCapMicro: 500_000_000, challengeTtlSeconds: 300,
  };
  const guard = new PolicyGuard(policy, new InMemoryPolicyLedger());
  const txs = new InMemoryTxStatusProvider();
  const facilitator = new Facilitator(txs);
  let n = 0;
  const rail = new SelfHostedVerifyPayRail(async (r, payerAccount) => {
    const txHash = `tx-${++n}`;
    txs.set(txHash, { status: "finalized", amountMicro: r.amountMicro, recipient: r.payTo, sender: payerAccount, asset: r.asset });
    return txHash;
  }, facilitator);
  const audit = new AuditTrail();
  return { flow: new BuyerFlow(verifier, guard, rail, audit), facilitator, audit };
}

function quote(amountMicro: number, challengeId: string): PaymentRequirements {
  const now = Date.now();
  return {
    scheme: "concordium-verify-pay", network: "testnet", asset: "CCD",
    amountMicro, payTo: OWNER, resource: "GET /data/report",
    challengeId, issuedAt: now, expiresAt: now + 300_000,
  };
}

test("end-to-end: verified seller settles; audit chain is complete and valid", async () => {
  const { flow, facilitator, audit } = makeFlow();
  const q = quote(2_000_000, "f1");
  facilitator.issue(q);
  const out = await flow.buy({ requirements: q, payeeBadge: BADGE, payerBadge: null, payerAccount: PAYER });
  assert.equal(out.kind, "settled");
  assert.deepEqual(audit.all().map((r) => r.type), ["BADGE_CHECKED", "POLICY_APPROVED", "PAYMENT_SETTLED"]);
  assert.equal(audit.verify(), -1);
});

test("revoked seller: badge rejection, no payment attempted, rejection audited", async () => {
  const { flow, audit } = makeFlow("Revoked");
  const out = await flow.buy({ requirements: quote(2_000_000, "f2"), payeeBadge: BADGE, payerBadge: null, payerAccount: PAYER });
  assert.equal(out.kind, "badge_rejected");
  assert.deepEqual(audit.all().map((r) => r.type), ["BADGE_CHECKED"]);
});

test("over-cap amount: policy rejection after a clean badge check", async () => {
  const { flow, audit } = makeFlow();
  const out = await flow.buy({ requirements: quote(200_000_000, "f3"), payeeBadge: BADGE, payerBadge: null, payerAccount: PAYER });
  assert.equal(out.kind, "policy_rejected");
  assert.deepEqual(audit.all().map((r) => r.type), ["BADGE_CHECKED", "POLICY_REJECTED"]);
});

test("seller gateway: 402 challenge, then proof releases the resource", async () => {
  const txs = new InMemoryTxStatusProvider();
  const facilitator = new Facilitator(txs);
  const server = createSellerGateway(
    { network: "testnet", asset: "CCD", amountMicro: 500, payTo: OWNER, resource: "GET /resource", challengeTtlSeconds: 300 },
    facilitator,
    { report: "the-data" },
  );
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  try {
    const first = await fetch(`http://127.0.0.1:${port}/resource`);
    assert.equal(first.status, 402);
    const body = (await first.json()) as { accepts: PaymentRequirements[] };
    const requirements = body.accepts[0];
    txs.set("gw-tx", { status: "finalized", amountMicro: 500, recipient: OWNER, sender: PAYER, asset: "CCD" });
    const second = await fetch(`http://127.0.0.1:${port}/resource`, {
      headers: {
        "x-payment": encodeHeader({
          scheme: "concordium-verify-pay", network: "testnet",
          challengeId: requirements.challengeId, txHash: "gw-tx", payerAccount: PAYER,
        }),
      },
    });
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), { report: "the-data" });
    assert.ok(second.headers.get("x-payment-response"));
  } finally {
    server.close();
  }
});
