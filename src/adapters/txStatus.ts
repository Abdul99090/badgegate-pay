// TxStatusProvider — the facilitator's view of the chain.
//
// The production implementation reads getTransactionStatus through
// @concordium/web-sdk (>= 12) against the public testnet node; it is wired
// when the sponsor/payer wallets exist (human step). Everything the
// facilitator DECIDES is implemented against this interface and tested with
// the in-memory provider below — the SDK call is transport, not logic.

export interface TxSummary {
  status: "finalized" | "committed" | "absent";
  /** Set when the tx is a payment in the expected asset. */
  amountMicro: number | null;
  recipient: string | null;
  sender: string | null;
  asset: string | null;
}

export interface TxStatusProvider {
  getTxSummary(txHash: string): Promise<TxSummary>;
}

export class InMemoryTxStatusProvider implements TxStatusProvider {
  private txs = new Map<string, TxSummary>();
  set(txHash: string, summary: TxSummary): void {
    this.txs.set(txHash, summary);
  }
  async getTxSummary(txHash: string): Promise<TxSummary> {
    return (
      this.txs.get(txHash) ?? {
        status: "absent",
        amountMicro: null,
        recipient: null,
        sender: null,
        asset: null,
      }
    );
  }
}
