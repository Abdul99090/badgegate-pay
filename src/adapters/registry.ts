// RegistryClient — adapter over the hosted Agent Registry MCP service
// (JSON-RPC 2.0 at https://agent-registry-mcp.concordium.com/mcp).
// The hosted service holds no private keys; builder tools return sign-ready
// payloads (used later, at registration time, by the owner's wallet).

import type {
  AgentRecord,
  Cis8KeyOwner,
  ContractAddress,
  ExternalReference,
  NetworkId,
} from "../core/types.ts";

export interface ParsedBadge {
  contract: ContractAddress;
  tokenId: string;
}

export interface RegistryClient {
  parseBadge(badgeShort: string): Promise<ParsedBadge>;
  agentOf(tokenId: string): Promise<AgentRecord | null>;
  ownerOfKey(key: ExternalReference["key"]): Promise<Cis8KeyOwner | null>;
}

interface McpToolResult {
  content?: { type: string; text: string }[];
  isError?: boolean;
}

export class McpRegistryClient implements RegistryClient {
  private seq = 0;
  private mcpUrl: string;
  private network: NetworkId;
  private fetchFn: typeof fetch;

  constructor(
    mcpUrl: string,
    network: NetworkId,
    fetchFn: typeof fetch = fetch,
  ) {
    this.mcpUrl = mcpUrl;
    this.network = network;
    this.fetchFn = fetchFn;
  }

  private async call<T>(tool: string, args: Record<string, unknown>): Promise<T> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await this.fetchFn(this.mcpUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: ++this.seq,
            method: "tools/call",
            params: { name: tool, arguments: args },
          }),
        });
        if (res.status === 429) {
          // Hosted MCP rate-limits per IP — back off and retry.
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
          continue;
        }
        if (!res.ok) throw new Error(`MCP HTTP ${res.status}`);
        const body = (await res.json()) as {
          result?: McpToolResult;
          error?: { message?: string };
        };
        if (body.error)
          throw new Error(`MCP error: ${body.error.message ?? "unknown"}`);
        const text = body.result?.content?.find((c) => c.type === "text")?.text;
        if (text === undefined) throw new Error(`MCP ${tool}: empty result`);
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new Error(`MCP ${tool}: non-JSON result: ${text.slice(0, 120)}`);
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(`MCP ${tool} failed`);
  }

  async parseBadge(badgeShort: string): Promise<ParsedBadge> {
    const r = await this.call<{
      contract_index: number;
      contract_subindex: number;
      token_id: string;
    }>("parse_token_address", { token_address: badgeShort });
    return {
      contract: { index: r.contract_index, subindex: r.contract_subindex },
      tokenId: String(r.token_id),
    };
  }

  async agentOf(tokenId: string): Promise<AgentRecord | null> {
    const r = await this.call<{
      token_id?: string | number;
      owner_account?: string;
      agent_uri?: string;
      metadata_hash_hex?: string;
      agent_wallet?: string | null;
      status?: string;
      external_reference?: ExternalReference | null;
    } | null>("agent_of", { token_id: tokenId, network: this.network });
    if (!r || !r.owner_account) return null;
    return {
      tokenId: String(r.token_id ?? tokenId),
      ownerAccount: r.owner_account,
      agentUri: r.agent_uri ?? "",
      metadataHashHex: (r.metadata_hash_hex ?? "").toLowerCase(),
      agentWallet: r.agent_wallet ?? null,
      status: r.status === "Revoked" ? "Revoked" : "Active",
      externalReference: r.external_reference ?? null,
    };
  }

  async ownerOfKey(
    key: ExternalReference["key"],
  ): Promise<Cis8KeyOwner | null> {
    const r = await this.call<{
      owner_account?: string;
      status?: string;
    } | null>("owner_of_key", {
      external_key: {
        namespace: key.namespace,
        key_type: key.keyType,
        public_key_hex: key.publicKeyHex,
      },
      network: this.network,
    });
    if (!r || !r.owner_account) return null;
    return {
      ownerAccount: r.owner_account,
      status: r.status === "Revoked" ? "Revoked" : "Active",
    };
  }
}
