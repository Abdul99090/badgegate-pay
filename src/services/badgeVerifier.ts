// Badge Verifier — the trust decision. FAIL-CLOSED at every step:
// any error, timeout, mismatch or unknown state means NO payment.
//
// Steps (BUILD-PREP §2.1, cross-checked against the hosted checker's live
// behaviour on testnet):
//  1. parse badge (official MCP parse) — contract must be a trusted registry
//  2. agent_of → status must be Active
//  3. fetch the Agent Card bytes AS SERVED at agent_uri → SHA-256 must equal
//     the on-chain metadata_hash
//  4. the card's badge extension must name THIS badge and THIS registry
//  5. if the agent carries a CIS-8 external reference: owner_of_key must be
//     Active and owned by the same account that owns the agent

import { parseBadgeString } from "../core/badge.ts";
import { cardBadgeExtension, parseCard, sha256Hex } from "../core/card.ts";
import type {
  BadgeVerdict,
  CheckStep,
  ContractAddress,
} from "../core/types.ts";
import type { RegistryClient } from "../adapters/registry.ts";

export type FetchBytes = (url: string) => Promise<Uint8Array>;

export const defaultFetchBytes: FetchBytes = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

function sameContract(a: ContractAddress, b: ContractAddress): boolean {
  return a.index === b.index && a.subindex === b.subindex;
}

export class BadgeVerifier {
  private registry: RegistryClient;
  private trustedRegistries: ContractAddress[];
  private fetchBytes: FetchBytes;

  constructor(
    registry: RegistryClient,
    trustedRegistries: ContractAddress[],
    fetchBytes: FetchBytes = defaultFetchBytes,
  ) {
    this.registry = registry;
    this.trustedRegistries = trustedRegistries;
    this.fetchBytes = fetchBytes;
  }

  async verify(badgeInput: string): Promise<BadgeVerdict> {
    const steps: CheckStep[] = [];
    const reasons: string[] = [];
    const fail = (
      step: CheckStep["step"],
      reason: string,
      detail: string,
    ): BadgeVerdict => {
      steps.push({ step, ok: false, detail });
      reasons.push(reason);
      return { ok: false, badge: badgeInput, agent: null, steps, reasons };
    };

    // 0. Local shape/checksum gate — no network spent on garbage input.
    const parts = parseBadgeString(badgeInput);
    if (!parts)
      return fail("parse_badge", "badge_malformed", "not a Base58Check badge");
    const badge = parts.short;

    // 1. Parse via the official tool; registry must be trusted.
    let tokenId: string;
    try {
      const parsed = await this.registry.parseBadge(badge);
      tokenId = parsed.tokenId;
      if (!this.trustedRegistries.some((t) => sameContract(t, parsed.contract)))
        return fail(
          "registry_trusted",
          "registry_not_trusted",
          `contract ${parsed.contract.index},${parsed.contract.subindex} not in trusted set`,
        );
      steps.push({
        step: "parse_badge",
        ok: true,
        detail: `token ${tokenId} in registry ${parsed.contract.index},${parsed.contract.subindex}`,
      });
      steps.push({ step: "registry_trusted", ok: true, detail: "trusted" });
    } catch (e) {
      return fail("parse_badge", "badge_parse_failed", String(e));
    }

    // 2. Agent must exist and be Active.
    let agent;
    try {
      agent = await this.registry.agentOf(tokenId);
    } catch (e) {
      return fail("agent_active", "registry_unreachable", String(e));
    }
    if (!agent) return fail("agent_active", "agent_not_found", "no agent record");
    if (agent.status !== "Active")
      return fail("agent_active", "agent_revoked", `status=${agent.status}`);
    steps.push({ step: "agent_active", ok: true, detail: "Active" });

    // 3. Card bytes as served must hash to the on-chain metadata hash.
    let cardBytes: Uint8Array;
    try {
      cardBytes = await this.fetchBytes(agent.agentUri);
    } catch (e) {
      return fail("card_hash_matches", "card_fetch_failed", String(e));
    }
    const servedHash = sha256Hex(cardBytes);
    if (servedHash !== agent.metadataHashHex)
      return fail(
        "card_hash_matches",
        "card_hash_mismatch",
        `served ${servedHash} != on-chain ${agent.metadataHashHex}`,
      );
    steps.push({ step: "card_hash_matches", ok: true, detail: servedHash });

    // 4. The card must declare this badge, issued by the trusted registry.
    const card = parseCard(cardBytes);
    if (!card)
      return fail("badge_extension_matches", "card_not_json", "card is not JSON");
    const ext = cardBadgeExtension(card);
    if (!ext)
      return fail(
        "badge_extension_matches",
        "badge_extension_missing",
        "no concordium-badge extension in card",
      );
    const extParts = parseBadgeString(ext.tokenAddressCaip19);
    if (!extParts || extParts.short !== badge)
      return fail(
        "badge_extension_matches",
        "badge_extension_mismatch",
        "card names a different badge",
      );
    if (
      ext.cis8004 &&
      !this.trustedRegistries.some((t) => sameContract(t, ext.cis8004!))
    )
      return fail(
        "badge_extension_matches",
        "badge_extension_registry_mismatch",
        "card names a different registry",
      );
    steps.push({
      step: "badge_extension_matches",
      ok: true,
      detail: ext.tokenAddressCaip19,
    });

    // 5. CIS-8 binding, when present, must be Active and owned by the agent owner.
    if (agent.externalReference?.kind === "Cis8") {
      try {
        const owner = await this.registry.ownerOfKey(
          agent.externalReference.key,
        );
        if (!owner)
          return fail("cis8_binding", "cis8_key_unknown", "key not registered");
        if (owner.status !== "Active")
          return fail("cis8_binding", "cis8_binding_revoked", "binding not Active");
        if (owner.ownerAccount !== agent.ownerAccount)
          return fail(
            "cis8_binding",
            "cis8_owner_mismatch",
            "CIS-8 key owner != agent owner",
          );
        steps.push({ step: "cis8_binding", ok: true, detail: "Active, same owner" });
      } catch (e) {
        return fail("cis8_binding", "cis8_check_failed", String(e));
      }
    } else {
      steps.push({
        step: "cis8_binding",
        ok: true,
        detail: "no external reference (native agent) — skipped",
      });
    }

    return { ok: true, badge, agent, steps, reasons: [] };
  }
}
