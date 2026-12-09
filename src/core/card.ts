// Agent Card helpers: hashing + the badge extension check.
//
// The registry anchors trust in one fact: SHA-256 of the exact bytes served at
// agent_uri must equal the on-chain metadata_hash. Cards are therefore always
// hashed as served bytes, never re-serialised.

import { createHash } from "node:crypto";

export const BADGE_EXTENSION_URI =
  "https://docs.concordium.com/a2a-extensions/concordium-badge/v1";

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export interface AgentCardLike {
  name?: unknown;
  capabilities?: { extensions?: unknown };
  registrations?: unknown;
  [k: string]: unknown;
}

/** The badge extension as issued by the registry (shape verified live on
 *  testnet 19 Nov 2026 via GET /v1/get-badge-JSON/{badge}):
 *  capabilities.extensions[] entry with uri = BADGE_EXTENSION_URI and
 *  params.tokenAddress in CAIP-19 form (ccd:<genesis>/cis-2:<short>),
 *  params.contracts.cis8004 = "ccd:<genesis>:<index>.<subindex>". */
export interface BadgeExtension {
  tokenAddressCaip19: string;
  cis8004: { index: number; subindex: number } | null;
}

export function cardBadgeExtension(card: AgentCardLike): BadgeExtension | null {
  const exts = (card.capabilities as { extensions?: unknown } | undefined)
    ?.extensions;
  if (!Array.isArray(exts)) return null;
  for (const ext of exts) {
    if (
      ext &&
      typeof ext === "object" &&
      (ext as { uri?: unknown }).uri === BADGE_EXTENSION_URI
    ) {
      const params = (ext as { params?: Record<string, unknown> }).params;
      const tokenAddress = params?.tokenAddress;
      if (typeof tokenAddress !== "string" || tokenAddress.length === 0) {
        return null;
      }
      let cis8004: BadgeExtension["cis8004"] = null;
      const contracts = params?.contracts as
        | Record<string, unknown>
        | undefined;
      const raw = contracts?.cis8004;
      if (typeof raw === "string") {
        const m = /:(\d+)\.(\d+)$/.exec(raw);
        if (m) cis8004 = { index: Number(m[1]), subindex: Number(m[2]) };
      }
      return { tokenAddressCaip19: tokenAddress, cis8004 };
    }
  }
  return null;
}

export function parseCard(bytes: Uint8Array): AgentCardLike | null {
  try {
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (obj && typeof obj === "object") return obj as AgentCardLike;
    return null;
  } catch {
    return null;
  }
}
