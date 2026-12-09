import { test } from "node:test";
import assert from "node:assert/strict";
import { AuditTrail, canonicalJson, type AuditRecordInput } from "../src/core/audit.ts";

function input(over: Partial<AuditRecordInput> = {}): AuditRecordInput {
  return {
    type: "BADGE_CHECKED",
    badgePayer: null,
    badgePayee: "BADGE1",
    tokenId: "0",
    ownerAccount: "acct",
    cardHashHex: "ab",
    policyVersion: null,
    decisionReason: "badge_valid",
    amountMicro: null,
    asset: null,
    network: "testnet",
    challengeId: "c1",
    txHash: null,
    sponsorAccount: null,
    settlementStatus: null,
    ...over,
  };
}

test("canonical JSON is key-order independent", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 4, c: 3 } }), canonicalJson({ a: { c: 3, d: 4 }, b: 1 }));
});

test("hash chain verifies and links records", () => {
  const times = [new Date(1000), new Date(2000), new Date(3000)];
  let i = 0;
  const trail = new AuditTrail(() => times[i++]);
  trail.append(input());
  trail.append(input({ type: "POLICY_APPROVED", policyVersion: 1 }));
  trail.append(input({ type: "PAYMENT_SETTLED", txHash: "tx1", settlementStatus: "finalized" }));
  assert.equal(trail.verify(), -1);
  assert.equal(trail.all()[1].prevRecordHash, trail.all()[0].recordHash);
  assert.equal(trail.head()?.type, "PAYMENT_SETTLED");
});

test("tampering with a record breaks verification at that record", () => {
  const trail = new AuditTrail(() => new Date(1000));
  trail.append(input());
  trail.append(input({ type: "POLICY_APPROVED" }));
  (trail.all()[0] as { decisionReason: string }).decisionReason = "forged";
  assert.equal(trail.verify(), 0);
});
