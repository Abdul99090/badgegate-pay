// Audit Trail — append-only, hash-chained records.
//
// Each record carries prevRecordHash and recordHash = SHA-256 over the
// canonical JSON of the record (hash fields excluded). Only recordHash is
// anchored on-chain (one anchor per demo run / settlement batch — panel
// decision 19 Nov); the full records stay off-chain. No personal data ever:
// only public on-chain identifiers and hashes.

import { createHash } from "node:crypto";

export type AuditEventType =
  | "BADGE_CHECKED"
  | "POLICY_APPROVED"
  | "POLICY_REJECTED"
  | "PAYMENT_SIGNED"
  | "PAYMENT_SETTLED"
  | "RESOURCE_RELEASED";

export interface AuditRecordInput {
  type: AuditEventType;
  badgePayer: string | null;
  badgePayee: string | null;
  tokenId: string | null;
  ownerAccount: string | null;
  cardHashHex: string | null;
  policyVersion: number | null;
  decisionReason: string | null;
  amountMicro: number | null;
  asset: string | null;
  network: string | null;
  challengeId: string | null;
  txHash: string | null;
  sponsorAccount: string | null;
  settlementStatus: string | null;
}

export interface AuditRecord extends AuditRecordInput {
  id: number;
  timestamp: string; // ISO 8601
  prevRecordHash: string;
  recordHash: string;
}

/** Canonical JSON: object keys sorted recursively, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    "{" +
    keys
      .map(
        (k) =>
          JSON.stringify(k) +
          ":" +
          canonicalJson((value as Record<string, unknown>)[k]),
      )
      .join(",") +
    "}"
  );
}

function hashRecordBody(body: Record<string, unknown>): string {
  return createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
}

export const GENESIS_HASH = "0".repeat(64);

export class AuditTrail {
  private records: AuditRecord[] = [];
  private now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  append(input: AuditRecordInput): AuditRecord {
    const prevRecordHash =
      this.records.length === 0
        ? GENESIS_HASH
        : this.records[this.records.length - 1].recordHash;
    const body: Record<string, unknown> = {
      ...input,
      id: this.records.length,
      timestamp: this.now().toISOString(),
      prevRecordHash,
    };
    const recordHash = hashRecordBody(body);
    const record = { ...body, recordHash } as unknown as AuditRecord;
    this.records.push(record);
    return record;
  }

  all(): readonly AuditRecord[] {
    return this.records;
  }

  head(): AuditRecord | null {
    return this.records.length === 0
      ? null
      : this.records[this.records.length - 1];
  }

  /** Re-walk the chain; returns the index of the first broken record or -1. */
  verify(): number {
    let prev = GENESIS_HASH;
    for (let i = 0; i < this.records.length; i++) {
      const r = this.records[i];
      if (r.prevRecordHash !== prev) return i;
      const { recordHash, ...rest } = r;
      if (hashRecordBody(rest as Record<string, unknown>) !== recordHash)
        return i;
      prev = recordHash;
    }
    return -1;
  }

  toJsonl(): string {
    return this.records.map((r) => canonicalJson(r)).join("\n") + "\n";
  }
}
