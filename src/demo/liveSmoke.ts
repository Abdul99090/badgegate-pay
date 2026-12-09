// Live smoke test against the hosted testnet registry (read-only).
// Run: node src/demo/liveSmoke.ts
import { McpRegistryClient } from "../adapters/registry.ts";
import { BadgeVerifier } from "../services/badgeVerifier.ts";

const client = new McpRegistryClient(
  "https://agent-registry-mcp.concordium.com/mcp",
  "testnet",
);

const parsed = await client.parseBadge("JyP9TtQC3HCNrTYR3sc2T");
console.log("parseBadge:", parsed);

const agent = await client.agentOf("0");
console.log("agentOf(0):", {
  tokenId: agent?.tokenId,
  status: agent?.status,
  agentUri: agent?.agentUri,
  metadataHashHex: agent?.metadataHashHex?.slice(0, 16) + "…",
});

// Token 0's card URL is dead (404) on the live testnet, so a correct
// fail-closed verifier MUST reject this badge.
const verifier = new BadgeVerifier(client, [{ index: 12802, subindex: 0 }]);
const verdict = await verifier.verify("JyP9TtQC3HCNrTYR3sc2T");
console.log("verify(token 0 badge): ok =", verdict.ok, "reasons =", verdict.reasons);
for (const s of verdict.steps) console.log(`  step ${s.step}: ok=${s.ok} — ${s.detail}`);
