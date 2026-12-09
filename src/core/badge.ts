// Badge string handling.
//
// A "badge" is the CIS-2 token address of an agent's CIS-8004 NFT in short
// Base58Check form (e.g. "JyP9TtQC3HCNrTYR3sc2T" on testnet), or the canonical
// CAIP-19 form: ccd:<genesis-prefix>/cis-2:<short-form>.
//
// Local responsibilities: shape + checksum validation only (fail fast, no
// network). Authoritative parsing (contract, tokenId) goes through the hosted
// MCP `parse_token_address` tool via the RegistryClient adapter.

import { isBase58Check } from "./base58check.ts";

const CAIP19_RE = /^ccd:([0-9a-fA-F]+)\/cis-2:(.+)$/;

export interface BadgeParts {
  /** Short Base58Check form. */
  short: string;
  /** Genesis-hash prefix when the badge was given in CAIP-19 form, else null. */
  genesisPrefix: string | null;
}

/** Validate a badge string (either form). Returns its parts or null. */
export function parseBadgeString(badge: string): BadgeParts | null {
  if (typeof badge !== "string") return null;
  const m = CAIP19_RE.exec(badge.trim());
  const short = m ? m[2] : badge.trim();
  // CIS-2 token addresses are compact; reject absurd lengths before checksum.
  if (short.length < 10 || short.length > 40) return null;
  if (!isBase58Check(short)) return null;
  return { short, genesisPrefix: m ? m[1].toLowerCase() : null };
}

export function isValidBadgeString(badge: string): boolean {
  return parseBadgeString(badge) !== null;
}

export function toCaip19(badge: string, genesisPrefix: string): string | null {
  const parts = parseBadgeString(badge);
  if (!parts) return null;
  return `ccd:${genesisPrefix.toLowerCase()}/cis-2:${parts.short}`;
}
