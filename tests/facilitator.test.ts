import { test } from "node:test";
import assert from "node:assert/strict";
import type { PaymentPayload, PaymentRequirements } from "../src/core/x402.ts";
import { InMemoryTxStatusProvider } from "../src/adapters/txStatus.ts";
import { Facilitator } from "../src/services/facilitator.ts";

const NOW = 1_000_000;

function req(over: Partial<PaymentRequirements> = {}): PaymentRequirements {
  return {
    scheme: "concordium-verify-pay",
    network: "testnet",
    asset: "CCD",
    amountMicro: 500,
    payTo: "payee-acct",
    resource: "GET /data/report",
    challengeId: "chal-1",
    issuedAt: NOW,
    expiresAt: NOW + 60_000,
    ...over,
  };
}

function world() {
  const txs = new InMemoryTxStatusProvider();
  const f = new Facilitator(txs, () => NOW + 1000);
  return { txs, f };
}

function payload(over: Partial<PaymentPayload> = {}): PaymentPayload {
  return {
    scheme: "concordium-verify-pay",
    network: "testnet",
    challengeId: "chal-1",
    txHash: "tx-1",
    payerAccount: "payer-acct",
    ...over,
  };
}

function finalized(txs: InMemoryTxStatusProvider, over = {}) {
  txs.set("tx-1", {
    status: "finalized",
    amountMicro: 500,
    recipient: "payee-acct",
    sender: "payer-acct",
    asset: "CCD",
    ...over,
  });
}

test("accepts a finalized, exactly matching payment", async () => {
  const { txs, f } = world();
  f.issue(req());
  finalized(txs);
  const r = await f.verify(payload());
  assert.equal(r.ok, true);
});

test("unknown challenge and replay are rejected", async () => {
  const { txs, f } = world();
  assert.equal((await f.verify(payload())).error, "unknown_challenge");
  f.issue(req());
  finalized(txs);
  assert.equal((await f.verify(payload())).ok, true);
  assert.equal((await f.verify(payload())).error, "challenge_replay");
});

test("committed (not finalized) and absent transactions are rejected", async () => {
  const { txs, f } = world();
  f.issue(req());
  assert.equal((await f.verify(payload())).error, "tx_not_found");
  finalized(txs, { status: "committed" });
  assert.equal((await f.verify(payload())).error, "tx_not_finalized");
});

test("amount / recipient / asset mismatch consume the challenge and reject", async () => {
  for (const [over, err] of [
    [{ amountMicro: 499 }, "tx_amount_mismatch"],
    [{ recipient: "other" }, "tx_recipient_mismatch"],
    [{ asset: "PLT" }, "tx_asset_mismatch"],
  ] as const) {
    const { txs, f } = world();
    f.issue(req());
    finalized(txs, over);
    const r = await f.verify(payload());
    assert.equal(r.error, err);
    assert.equal(r.consumed, true);
    assert.equal((await f.verify(payload())).error, "challenge_replay");
  }
});

test("expired challenge is rejected and consumed", async () => {
  const { txs, f } = world();
  f.issue(req({ expiresAt: NOW + 500 })); // facilitator clock is NOW+1000
  finalized(txs);
  const r = await f.verify(payload());
  assert.equal(r.error, "challenge_expired");
});

test("the same tx cannot pay two different challenges", async () => {
  const { txs, f } = world();
  f.issue(req());
  f.issue(req({ challengeId: "chal-2" }));
  finalized(txs);
  assert.equal((await f.verify(payload())).ok, true);
  assert.equal((await f.verify(payload({ challengeId: "chal-2" }))).error, "tx_replay");
});
