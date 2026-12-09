import { test } from "node:test";
import assert from "node:assert/strict";
import {
  InMemoryPolicyLedger,
  PolicyGuard,
  type PaymentIntent,
  type Policy,
} from "../src/core/policy.ts";

const NOW = Date.UTC(2026, 10, 19, 3, 0, 0); // 19 Nov 2026 03:00 UTC

const policy: Policy = {
  version: 7,
  network: "testnet",
  allowedAssets: ["CCD"],
  counterpartyAllowlist: ["BADGE1"],
  perTxCapMicro: 100,
  dailyCapMicro: 250,
  challengeTtlSeconds: 300,
};

function intent(over: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    counterpartyBadge: "BADGE1",
    payeeAccount: "acct",
    amountMicro: 80,
    asset: "CCD",
    network: "testnet",
    challengeId: "c1",
    challengeIssuedAt: NOW,
    challengeExpiresAt: NOW + 60_000,
    ...over,
  };
}

function guard(ledger = new InMemoryPolicyLedger()) {
  return new PolicyGuard(policy, ledger, () => NOW);
}

test("allows an in-policy payment and reserves headroom", () => {
  const g = guard();
  const d = g.evaluate(intent());
  assert.equal(d.allow, true);
  assert.equal(d.policyVersion, 7);
});

test("rejects over per-tx cap, wrong asset, wrong network, non-allowlisted", () => {
  const g = guard();
  assert.ok(g.evaluate(intent({ amountMicro: 101, challengeId: "a" })).reasons.includes("amount_over_per_tx_cap"));
  assert.ok(g.evaluate(intent({ asset: "XXX", challengeId: "b" })).reasons.includes("asset_not_allowed"));
  assert.ok(g.evaluate(intent({ network: "mainnet", challengeId: "c" })).reasons.includes("network_not_allowed"));
  assert.ok(g.evaluate(intent({ counterpartyBadge: "NOPE", challengeId: "d" })).reasons.includes("counterparty_not_allowlisted"));
});

test("rejects expired and over-long challenges", () => {
  const g = guard();
  assert.ok(g.evaluate(intent({ challengeId: "e", challengeExpiresAt: NOW - 1 })).reasons.includes("challenge_expired"));
  assert.ok(
    g.evaluate(intent({ challengeId: "f", challengeExpiresAt: NOW + 301_000 })).reasons.includes("challenge_ttl_too_long"),
  );
});

test("daily cap counts reservations: concurrent intents cannot overspend", () => {
  const g = guard();
  assert.equal(g.evaluate(intent({ challengeId: "r1", amountMicro: 100 })).allow, true);
  assert.equal(g.evaluate(intent({ challengeId: "r2", amountMicro: 100 })).allow, true);
  // 200 reserved of 250 daily; a third 80 would project to 280 → rejected.
  const third = g.evaluate(intent({ challengeId: "r3", amountMicro: 80 }));
  assert.equal(third.allow, false);
  assert.ok(third.reasons.includes("amount_over_daily_cap"));
  // Releasing r1 frees headroom again.
  assert.equal(g.release("r1"), true);
  assert.equal(g.evaluate(intent({ challengeId: "r3", amountMicro: 80 })).allow, true);
});

test("commit moves reservation to settled; challenge cannot be reused", () => {
  const ledger = new InMemoryPolicyLedger();
  const g = guard(ledger);
  assert.equal(g.evaluate(intent()).allow, true);
  assert.equal(g.commit("c1"), true);
  assert.equal(ledger.settledOn("2026-11-19"), 80);
  const again = g.evaluate(intent());
  assert.equal(again.allow, false);
  assert.ok(again.reasons.includes("challenge_replay"));
});
