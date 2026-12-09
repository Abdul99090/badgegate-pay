// PaymentRail — how a payment gets executed and proven.
//
// Self-hosted Verify & Pay mode (the documented Concordium pattern, and the
// only mode available until/unless the programme publishes a hosted
// facilitator): the payer executes the payment transaction on-chain itself,
// then presents {txHash} to the facilitator, which validates it against the
// quote. The hosted mode drops in behind this same interface later.

import type { PaymentPayload, PaymentRequirements } from "../core/x402.ts";
import type { Facilitator } from "./facilitator.ts";

/** Executes the on-chain payment for a quote; returns the tx hash.
 *  Production: @concordium/web-sdk transfer signed by the payer (optionally
 *  co-signed by the Protocol 10 sponsor service). Tests/demo: fake. */
export type PayerExecutor = (
  req: PaymentRequirements,
  payerAccount: string,
) => Promise<string>;

export class SelfHostedVerifyPayRail {
  private execute: PayerExecutor;
  private facilitator: Facilitator;

  constructor(execute: PayerExecutor, facilitator: Facilitator) {
    this.execute = execute;
    this.facilitator = facilitator;
  }

  /** Pay a quote and prove it. Returns the facilitator's verdict. */
  async payAndProve(req: PaymentRequirements, payerAccount: string) {
    const txHash = await this.execute(req, payerAccount);
    const payload: PaymentPayload = {
      scheme: "concordium-verify-pay",
      network: req.network,
      challengeId: req.challengeId,
      txHash,
      payerAccount,
    };
    const verdict = await this.facilitator.verify(payload);
    return { txHash, payload, verdict };
  }
}
