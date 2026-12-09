// Shared types for BadgeGate Pay.

export interface ContractAddress {
  index: number;
  subindex: number;
}

export type NetworkId = "testnet" | "mainnet" | "devnet";

/** On-chain agent record, as returned by the registry (MCP agent_of / list_agents). */
export interface AgentRecord {
  tokenId: string; // decimal string, u64
  ownerAccount: string; // Base58Check Concordium account address
  agentUri: string;
  metadataHashHex: string; // SHA-256 of the served Agent Card bytes
  agentWallet: string | null;
  status: "Active" | "Revoked";
  externalReference: ExternalReference | null;
}

export interface ExternalReference {
  kind: "Cis8";
  contract: ContractAddress;
  key: {
    namespace: string; // CAIP-2, e.g. "eip155:1"
    keyType: string; // e.g. "secp256k1-uncompressed" | "ed25519"
    publicKeyHex: string;
  };
}

export interface Cis8KeyOwner {
  ownerAccount: string;
  status: "Active" | "Revoked";
}

export type CheckStepName =
  | "parse_badge"
  | "registry_trusted"
  | "agent_active"
  | "card_hash_matches"
  | "badge_extension_matches"
  | "cis8_binding";

export interface CheckStep {
  step: CheckStepName;
  ok: boolean;
  detail: string;
}

export interface BadgeVerdict {
  ok: boolean;
  badge: string;
  agent: AgentRecord | null;
  steps: CheckStep[];
  /** Machine-readable rejection reasons; empty when ok. */
  reasons: string[];
}
