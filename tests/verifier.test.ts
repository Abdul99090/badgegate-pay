import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDemoAgent, FakeRegistryClient } from "../src/adapters/inMemory.ts";
import { BadgeVerifier } from "../src/services/badgeVerifier.ts";
import type { ExternalReference } from "../src/core/types.ts";

const BADGE = "JyP9TtQC3HCNrTYR3sc2T";
const OWNER = "3dt3UMPzRASZndjmKpSWgCP2HhmoxZrgs8FDPtZjNHZzj13hhB";
const URI = "https://seller.example/.well-known/agent-card.json";
const TRUSTED = [{ index: 12802, subindex: 0 }];

function world(over: Parameters<typeof buildDemoAgent>[0] = {
  badge: BADGE, tokenId: "0", ownerAccount: OWNER, agentUri: URI,
}) {
  const registry = new FakeRegistryClient();
  const { agent, cardBytes } = buildDemoAgent(over);
  registry.agents.set(agent.tokenId, agent);
  registry.badges.set(BADGE, { contract: TRUSTED[0], tokenId: agent.tokenId });
  return { registry, agent, cardBytes };
}

function verifier(registry: FakeRegistryClient, bytes: Uint8Array) {
  return new BadgeVerifier(registry, TRUSTED, async () => bytes);
}

test("happy path: active agent, served card hash matches, extension matches", async () => {
  const { registry, cardBytes } = world();
  const v = await verifier(registry, cardBytes).verify(BADGE);
  assert.equal(v.ok, true, JSON.stringify(v.reasons));
  assert.equal(v.agent?.tokenId, "0");
  assert.ok(v.steps.every((s) => s.ok));
});

test("CAIP-19 form of the same badge also verifies", async () => {
  const { registry, cardBytes } = world();
  const v = await verifier(registry, cardBytes).verify(
    `ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:${BADGE}`,
  );
  assert.equal(v.ok, true, JSON.stringify(v.reasons));
});

test("revoked agent is rejected", async () => {
  const { registry, cardBytes } = world({
    badge: BADGE, tokenId: "0", ownerAccount: OWNER, agentUri: URI, status: "Revoked",
  });
  const v = await verifier(registry, cardBytes).verify(BADGE);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("agent_revoked"));
});

test("card fetch failure is rejected (fail-closed)", async () => {
  const { registry } = world();
  const v = await new BadgeVerifier(registry, TRUSTED, async () => {
    throw new Error("HTTP 404");
  }).verify(BADGE);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("card_fetch_failed"));
});

test("tampered card bytes fail the hash check", async () => {
  const { registry } = world();
  const v = await verifier(registry, new TextEncoder().encode("{}")).verify(BADGE);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("card_hash_mismatch"));
});

test("badge from an untrusted registry is rejected", async () => {
  const registry = new FakeRegistryClient();
  const { agent, cardBytes } = buildDemoAgent({
    badge: BADGE, tokenId: "0", ownerAccount: OWNER, agentUri: URI, registryIndex: 9999,
  });
  registry.agents.set("0", agent);
  registry.badges.set(BADGE, { contract: { index: 9999, subindex: 0 }, tokenId: "0" });
  const v = await verifier(registry, cardBytes).verify(BADGE);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("registry_not_trusted"));
});

test("malformed badge never reaches the network", async () => {
  const { registry, cardBytes } = world();
  const v = await verifier(registry, cardBytes).verify("garbage!!");
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("badge_malformed"));
});

const CIS8_REF: ExternalReference = {
  kind: "Cis8",
  contract: { index: 12801, subindex: 0 },
  key: { namespace: "eip155:1", keyType: "secp256k1-uncompressed", publicKeyHex: "aabbcc" },
};

test("CIS-8 binding: active + same owner passes", async () => {
  const { registry, cardBytes } = world({
    badge: BADGE, tokenId: "0", ownerAccount: OWNER, agentUri: URI, externalReference: CIS8_REF,
  });
  registry.keys.set("aabbcc", { ownerAccount: OWNER, status: "Active" });
  const v = await verifier(registry, cardBytes).verify(BADGE);
  assert.equal(v.ok, true, JSON.stringify(v.reasons));
});

test("CIS-8 binding: different owner is rejected", async () => {
  const { registry, cardBytes } = world({
    badge: BADGE, tokenId: "0", ownerAccount: OWNER, agentUri: URI, externalReference: CIS8_REF,
  });
  registry.keys.set("aabbcc", { ownerAccount: "someone-else", status: "Active" });
  const v = await verifier(registry, cardBytes).verify(BADGE);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes("cis8_owner_mismatch"));
});
