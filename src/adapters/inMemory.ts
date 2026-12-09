// In-memory fakes for tests and the offline demo. They implement the same
// interfaces as the live adapters, with response shapes copied from the real
// hosted MCP behaviour observed on testnet (19 Nov 2026).

import { sha256Hex } from "../core/card.ts";
import type {
  AgentRecord,
  Cis8KeyOwner,
  ExternalReference,
} from "../core/types.ts";
import type { ParsedBadge, RegistryClient } from "./registry.ts";

export class FakeRegistryClient implements RegistryClient {
  agents = new Map<string, AgentRecord>(); // tokenId -> record
  badges = new Map<string, ParsedBadge>(); // badge short -> parsed
  keys = new Map<string, Cis8KeyOwner>(); // publicKeyHex -> owner

  async parseBadge(badgeShort: string): Promise<ParsedBadge> {
    const p = this.badges.get(badgeShort);
    if (!p) throw new Error("config error: not a badge token address");
    return p;
  }
  async agentOf(tokenId: string): Promise<AgentRecord | null> {
    return this.agents.get(tokenId) ?? null;
  }
  async ownerOfKey(
    key: ExternalReference["key"],
  ): Promise<Cis8KeyOwner | null> {
    return this.keys.get(key.publicKeyHex.toLowerCase()) ?? null;
  }
}

/** Build a self-consistent demo agent: card bytes whose SHA-256 is the
 *  agent's on-chain metadata hash, with a badge extension naming the badge. */
export function buildDemoAgent(opts: {
  badge: string;
  tokenId: string;
  ownerAccount: string;
  agentUri: string;
  registryIndex?: number;
  genesisPrefix?: string;
  externalReference?: ExternalReference | null;
  status?: "Active" | "Revoked";
}): { agent: AgentRecord; cardBytes: Uint8Array } {
  const genesis = opts.genesisPrefix ?? "4221332d34e1694168c2a0c0b3fd0f27";
  const registryIndex = opts.registryIndex ?? 12802;
  const card = {
    protocolVersion: "1.0",
    name: "Demo Agent",
    description: "BadgeGate demo counterparty",
    url: opts.agentUri,
    capabilities: {
      extensions: [
        {
          uri: "https://docs.concordium.com/a2a-extensions/concordium-badge/v1",
          description: "Verified by Concordium badge",
          required: false,
          params: {
            tokenAddress: `ccd:${genesis}/cis-2:${opts.badge}`,
            contracts: {
              cis8004: `ccd:${genesis}:${registryIndex}.0`,
              cis8: `ccd:${genesis}:12801.0`,
            },
          },
        },
      ],
    },
    registrations: [
      { agentId: Number(opts.tokenId), agentRegistry: `ccd:${genesis}:${registryIndex}.0` },
    ],
    x402Support: true,
  };
  const cardBytes = new TextEncoder().encode(JSON.stringify(card));
  const agent: AgentRecord = {
    tokenId: opts.tokenId,
    ownerAccount: opts.ownerAccount,
    agentUri: opts.agentUri,
    metadataHashHex: sha256Hex(cardBytes),
    agentWallet: opts.ownerAccount,
    status: opts.status ?? "Active",
    externalReference: opts.externalReference ?? null,
  };
  return { agent, cardBytes };
}
