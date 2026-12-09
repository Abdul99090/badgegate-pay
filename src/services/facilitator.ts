// Facilitator (self-hosted, Verify & Pay) — validates a payment proof
// against the requirements it was issued under:
//   - challenge known, unconsumed, unexpired (anti-replay is atomic: the
//     challenge is consumed exactly once, on success OR on a final failure)
//   - transaction FINALIZED (panel rule: committed is not enough)
//   - transaction matches the quote exactly: recipient, amount, asset,
//     and (when known) the payer
// The hosted-facilitator mode, if the programme ever publishes one, slots in
// behind this same verify() contract.

import type { PaymentPayload, PaymentRequirements } from "../core/x402.ts";
import type { TxStatusProvider } from "../adapters/txStatus.ts";

export interface FacilitatorResult {
  ok: boolean;
  error: string | null;
  /** True when the failure is final for this challenge (consumed). */
  consumed: boolean;
}

export class Facilitator {
  private challenges = new Map<string, PaymentRequirements>();
  private consumedChallenges = new Set<string>();
  private consumedTx = new Set<string>();

  private txStatus: TxStatusProvider;
  private now: () => number;

  constructor(
    txStatus: TxStatusProvider,
    now: () => number = () => Date.now(),
  ) {
    this.txStatus = txStatus;
    this.now = now;
  }

  issue(req: PaymentRequirements): void {
    this.challenges.set(req.challengeId, req);
  }

  async verify(payload: PaymentPayload): Promise<FacilitatorResult> {
    const done = (ok: boolean, error: string | null, consumed: boolean) => ({
      ok,
      error,
      consumed,
    });

    const req = this.challenges.get(payload.challengeId);
    if (!req) return done(false, "unknown_challenge", false);
    if (this.consumedChallenges.has(payload.challengeId))
      return done(false, "challenge_replay", true);
    if (payload.network !== req.network)
      return done(false, "network_mismatch", false);
    if (this.now() > req.expiresAt) {
      this.consumedChallenges.add(payload.challengeId);
      return done(false, "challenge_expired", true);
    }
    if (this.consumedTx.has(payload.txHash))
      return done(false, "tx_replay", false);

    const tx = await this.txStatus.getTxSummary(payload.txHash);
    if (tx.status === "absent") return done(false, "tx_not_found", false);
    if (tx.status !== "finalized")
      return done(false, "tx_not_finalized", false);
    if (tx.recipient !== req.payTo) {
      this.consumedChallenges.add(payload.challengeId);
      return done(false, "tx_recipient_mismatch", true);
    }
    if (tx.amountMicro !== req.amountMicro) {
      this.consumedChallenges.add(payload.challengeId);
      return done(false, "tx_amount_mismatch", true);
    }
    if (tx.asset !== req.asset) {
      this.consumedChallenges.add(payload.challengeId);
      return done(false, "tx_asset_mismatch", true);
    }
    if (tx.sender !== null && tx.sender !== payload.payerAccount) {
      this.consumedChallenges.add(payload.challengeId);
      return done(false, "tx_sender_mismatch", true);
    }

    this.consumedChallenges.add(payload.challengeId);
    this.consumedTx.add(payload.txHash);
    return done(true, null, true);
  }
}
