// x402 wire types — Verify & Pay pattern (the flow Concordium's official
// x402 doc describes): the server answers 402 with payment requirements; the
// client executes the payment transaction on-chain itself, then retries with
// the txHash inside a base64 JSON payload in the X-PAYMENT header; the
// facilitator validates requirement match + getTransactionStatus(txHash)
// before the resource is released with an X-PAYMENT-RESPONSE header.

export interface PaymentRequirements {
  scheme: "concordium-verify-pay";
  network: string; // "testnet"
  asset: string; // "CCD" or a PLT token id
  /** Integer micro-units of the asset. */
  amountMicro: number;
  payTo: string; // payee Concordium account (or agentWallet)
  resource: string; // what is being bought, e.g. "GET /data/report"
  challengeId: string; // unique per quote — anti-replay anchor
  issuedAt: number; // epoch ms
  expiresAt: number; // epoch ms
}

export interface PaymentPayload {
  scheme: "concordium-verify-pay";
  network: string;
  challengeId: string;
  txHash: string;
  payerAccount: string;
}

export function encodeHeader(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

export function decodeHeader<T>(header: string): T | null {
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export interface PaymentResponse {
  success: boolean;
  txHash: string | null;
  network: string;
  challengeId: string;
  error: string | null;
}

export function paymentResponseHeader(r: PaymentResponse): string {
  return encodeHeader(r);
}
