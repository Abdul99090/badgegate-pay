// BuyerFlow — the core BadgeGate sequence for one payment:
//
//   quote → BADGE CHECK (fail-closed) → POLICY GUARD → pay → facilitator
//   verify → settle. Every step lands in the audit trail, including every
//   rejection. No badge, no deal; no policy pass, no signature; no finalized
//   matching transfer, no resource.

import { AuditTrail } from "../core/audit.ts";
import type { PaymentIntent, PolicyGuard } from "../core/policy.ts";
import type { PaymentRequirements } from "../core/x402.ts";
import type { BadgeVerifier } from "./badgeVerifier.ts";
import type { SelfHostedVerifyPayRail } from "./paymentRail.ts";

export interface BuyRequest {
  requirements: PaymentRequirements;
  payeeBadge: string;
  payerBadge: string | null;
  payerAccount: string;
}

export type BuyOutcome =
  | { kind: "settled"; txHash: string }
  | { kind: "badge_rejected"; reasons: string[] }
  | { kind: "policy_rejected"; reasons: string[] }
  | { kind: "payment_failed"; error: string };

export class BuyerFlow {
  private verifier: BadgeVerifier;
  private policy: PolicyGuard;
  private rail: SelfHostedVerifyPayRail;
  private audit: AuditTrail;

  constructor(
    verifier: BadgeVerifier,
    policy: PolicyGuard,
    rail: SelfHostedVerifyPayRail,
    audit: AuditTrail,
  ) {
    this.verifier = verifier;
    this.policy = policy;
    this.rail = rail;
    this.audit = audit;
  }

  async buy(req: BuyRequest): Promise<BuyOutcome> {
    const r = req.requirements;

    // 1. Badge check.
    const verdict = await this.verifier.verify(req.payeeBadge);
    this.audit.append({
      type: "BADGE_CHECKED",
      badgePayer: req.payerBadge,
      badgePayee: req.payeeBadge,
      tokenId: verdict.agent?.tokenId ?? null,
      ownerAccount: verdict.agent?.ownerAccount ?? null,
      cardHashHex: verdict.agent?.metadataHashHex ?? null,
      policyVersion: null,
      decisionReason: verdict.ok ? "badge_valid" : verdict.reasons.join(","),
      amountMicro: r.amountMicro,
      asset: r.asset,
      network: r.network,
      challengeId: r.challengeId,
      txHash: null,
      sponsorAccount: null,
      settlementStatus: null,
    });
    if (!verdict.ok || !verdict.agent)
      return { kind: "badge_rejected", reasons: verdict.reasons };

    // 2. Policy guard (reserves daily-cap headroom on approval).
    const intent: PaymentIntent = {
      counterpartyBadge: verdict.badge,
      payeeAccount: verdict.agent.agentWallet ?? verdict.agent.ownerAccount,
      amountMicro: r.amountMicro,
      asset: r.asset,
      network: r.network,
      challengeId: r.challengeId,
      challengeIssuedAt: r.issuedAt,
      challengeExpiresAt: r.expiresAt,
    };
    const decision = this.policy.evaluate(intent);
    this.audit.append({
      type: decision.allow ? "POLICY_APPROVED" : "POLICY_REJECTED",
      badgePayer: req.payerBadge,
      badgePayee: req.payeeBadge,
      tokenId: verdict.agent.tokenId,
      ownerAccount: verdict.agent.ownerAccount,
      cardHashHex: verdict.agent.metadataHashHex,
      policyVersion: decision.policyVersion,
      decisionReason: decision.allow ? "within_policy" : decision.reasons.join(","),
      amountMicro: r.amountMicro,
      asset: r.asset,
      network: r.network,
      challengeId: r.challengeId,
      txHash: null,
      sponsorAccount: null,
      settlementStatus: null,
    });
    if (!decision.allow)
      return { kind: "policy_rejected", reasons: decision.reasons };

    // 3. Pay + prove. Any failure releases the cap reservation.
    try {
      const { txHash, verdict: fv } = await this.rail.payAndProve(
        r,
        req.payerAccount,
      );
      if (!fv.ok) {
        this.policy.release(r.challengeId);
        this.audit.append({
          type: "PAYMENT_SETTLED",
          badgePayer: req.payerBadge,
          badgePayee: req.payeeBadge,
          tokenId: verdict.agent.tokenId,
          ownerAccount: verdict.agent.ownerAccount,
          cardHashHex: verdict.agent.metadataHashHex,
          policyVersion: decision.policyVersion,
          decisionReason: fv.error,
          amountMicro: r.amountMicro,
          asset: r.asset,
          network: r.network,
          challengeId: r.challengeId,
          txHash,
          sponsorAccount: null,
          settlementStatus: "failed",
        });
        return { kind: "payment_failed", error: fv.error ?? "verify_failed" };
      }
      this.policy.commit(r.challengeId);
      this.audit.append({
        type: "PAYMENT_SETTLED",
        badgePayer: req.payerBadge,
        badgePayee: req.payeeBadge,
        tokenId: verdict.agent.tokenId,
        ownerAccount: verdict.agent.ownerAccount,
        cardHashHex: verdict.agent.metadataHashHex,
        policyVersion: decision.policyVersion,
        decisionReason: "facilitator_verified",
        amountMicro: r.amountMicro,
        asset: r.asset,
        network: r.network,
        challengeId: r.challengeId,
        txHash,
        sponsorAccount: null,
        settlementStatus: "finalized",
      });
      return { kind: "settled", txHash };
    } catch (e) {
      this.policy.release(r.challengeId);
      return { kind: "payment_failed", error: String(e) };
    }
  }
}
