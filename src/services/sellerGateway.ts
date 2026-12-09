// Seller Gateway — the resource server side of x402 Verify & Pay.
// Plain node:http, no dependencies. GET a protected resource:
//   - without X-PAYMENT → 402 + payment requirements (fresh challenge)
//   - with X-PAYMENT    → facilitator validates the proof; on success the
//                         resource is released with X-PAYMENT-RESPONSE.

import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import {
  decodeHeader,
  paymentResponseHeader,
  type PaymentPayload,
  type PaymentRequirements,
} from "../core/x402.ts";
import type { Facilitator } from "./facilitator.ts";

export interface GatewayConfig {
  network: string;
  asset: string;
  amountMicro: number;
  payTo: string;
  resource: string;
  challengeTtlSeconds: number;
}

export function createSellerGateway(
  cfg: GatewayConfig,
  facilitator: Facilitator,
  resourceBody: unknown,
  now: () => number = () => Date.now(),
): Server {
  return createServer(async (req, res) => {
    if (req.method !== "GET" || req.url !== "/resource") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not_found" }));
      return;
    }

    const proofHeader = req.headers["x-payment"];
    if (typeof proofHeader !== "string") {
      const issuedAt = now();
      const requirements: PaymentRequirements = {
        scheme: "concordium-verify-pay",
        network: cfg.network,
        asset: cfg.asset,
        amountMicro: cfg.amountMicro,
        payTo: cfg.payTo,
        resource: cfg.resource,
        challengeId: randomUUID(),
        issuedAt,
        expiresAt: issuedAt + cfg.challengeTtlSeconds * 1000,
      };
      facilitator.issue(requirements);
      res.writeHead(402, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          x402Version: 1,
          error: "payment_required",
          accepts: [requirements],
        }),
      );
      return;
    }

    const payload = decodeHeader<PaymentPayload>(proofHeader);
    if (!payload) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "bad_x_payment_header" }));
      return;
    }
    const verdict = await facilitator.verify(payload);
    if (!verdict.ok) {
      res.writeHead(402, {
        "content-type": "application/json",
        "x-payment-response": paymentResponseHeader({
          success: false,
          txHash: payload.txHash,
          network: payload.network,
          challengeId: payload.challengeId,
          error: verdict.error,
        }),
      });
      res.end(JSON.stringify({ error: verdict.error }));
      return;
    }
    res.writeHead(200, {
      "content-type": "application/json",
      "x-payment-response": paymentResponseHeader({
        success: true,
        txHash: payload.txHash,
        network: payload.network,
        challengeId: payload.challengeId,
        error: null,
      }),
    });
    res.end(JSON.stringify(resourceBody));
  });
}
