// Policy Guard — the SpendGuard pattern applied to agent payments.
//
// Pure decision logic with injected clock + ledger, so it is fully testable
// offline. Panel-driven hardening (gpt-6.1-sol, 19 Nov): the guard RESERVES
// daily-cap headroom at approval time and the reservation is committed on
// settlement or released on failure — concurrent requests and retries can
// never overspend the daily cap.

export interface Policy {
  version: number;
  network: string;
  allowedAssets: string[];
  /** Badge short-forms allowed as counterparties. Empty = allow none. */
  counterpartyAllowlist: string[];
  perTxCapMicro: number;
  dailyCapMicro: number;
  challengeTtlSeconds: number;
}

export interface PaymentIntent {
  counterpartyBadge: string; // short form
  payeeAccount: string;
  amountMicro: number;
  asset: string;
  network: string;
  challengeId: string;
  challengeIssuedAt: number; // epoch ms
  challengeExpiresAt: number; // epoch ms
}

/** Ledger of settled spend + open reservations + consumed challenge ids.
 *  Implementations must make reserve/commit/release atomic in production;
 *  the in-memory implementation is single-process atomic by construction. */
export interface PolicyLedger {
  settledOn(dayKey: string): number;
  reservedOn(dayKey: string): number;
  reserve(dayKey: string, challengeId: string, amountMicro: number): boolean;
  commit(challengeId: string): boolean;
  release(challengeId: string): boolean;
  isChallengeConsumed(challengeId: string): boolean;
  consumeChallenge(challengeId: string): boolean;
}

export class InMemoryPolicyLedger implements PolicyLedger {
  private settled = new Map<string, number>();
  private reservations = new Map<
    string,
    { dayKey: string; amountMicro: number }
  >();
  private consumed = new Set<string>();

  settledOn(dayKey: string): number {
    return this.settled.get(dayKey) ?? 0;
  }
  reservedOn(dayKey: string): number {
    let sum = 0;
    for (const r of this.reservations.values())
      if (r.dayKey === dayKey) sum += r.amountMicro;
    return sum;
  }
  reserve(dayKey: string, challengeId: string, amountMicro: number): boolean {
    if (this.reservations.has(challengeId) || this.consumed.has(challengeId))
      return false;
    this.reservations.set(challengeId, { dayKey, amountMicro });
    return true;
  }
  commit(challengeId: string): boolean {
    const r = this.reservations.get(challengeId);
    if (!r) return false;
    this.reservations.delete(challengeId);
    this.settled.set(r.dayKey, this.settledOn(r.dayKey) + r.amountMicro);
    this.consumed.add(challengeId);
    return true;
  }
  release(challengeId: string): boolean {
    return this.reservations.delete(challengeId);
  }
  isChallengeConsumed(challengeId: string): boolean {
    return this.consumed.has(challengeId);
  }
  consumeChallenge(challengeId: string): boolean {
    if (this.consumed.has(challengeId)) return false;
    this.consumed.add(challengeId);
    return true;
  }
}

export interface PolicyDecision {
  allow: boolean;
  reasons: string[];
  policyVersion: number;
}

export function dayKeyOf(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10); // UTC day
}

export class PolicyGuard {
  private policy: Policy;
  private ledger: PolicyLedger;
  private now: () => number;

  constructor(
    policy: Policy,
    ledger: PolicyLedger,
    now: () => number = () => Date.now(),
  ) {
    this.policy = policy;
    this.ledger = ledger;
    this.now = now;
  }

  /** Evaluate an intent. On allow, cap headroom is RESERVED under the
   *  challenge id; the caller must commit() after settlement or release()
   *  on any failure path. */
  evaluate(intent: PaymentIntent): PolicyDecision {
    const p = this.policy;
    const reasons: string[] = [];
    const now = this.now();

    if (!Number.isInteger(intent.amountMicro) || intent.amountMicro <= 0)
      reasons.push("amount_not_positive_integer");
    if (intent.network !== p.network) reasons.push("network_not_allowed");
    if (!p.allowedAssets.includes(intent.asset))
      reasons.push("asset_not_allowed");
    if (!p.counterpartyAllowlist.includes(intent.counterpartyBadge))
      reasons.push("counterparty_not_allowlisted");
    if (intent.amountMicro > p.perTxCapMicro)
      reasons.push("amount_over_per_tx_cap");
    if (now > intent.challengeExpiresAt) reasons.push("challenge_expired");
    if (intent.challengeExpiresAt - intent.challengeIssuedAt > p.challengeTtlSeconds * 1000)
      reasons.push("challenge_ttl_too_long");
    if (this.ledger.isChallengeConsumed(intent.challengeId))
      reasons.push("challenge_replay");

    if (reasons.length === 0) {
      const dayKey = dayKeyOf(now);
      const projected =
        this.ledger.settledOn(dayKey) +
        this.ledger.reservedOn(dayKey) +
        intent.amountMicro;
      if (projected > p.dailyCapMicro) {
        reasons.push("amount_over_daily_cap");
      } else if (
        !this.ledger.reserve(dayKey, intent.challengeId, intent.amountMicro)
      ) {
        reasons.push("challenge_replay");
      }
    }

    return { allow: reasons.length === 0, reasons, policyVersion: p.version };
  }

  commit(challengeId: string): boolean {
    return this.ledger.commit(challengeId);
  }

  release(challengeId: string): boolean {
    return this.ledger.release(challengeId);
  }
}
