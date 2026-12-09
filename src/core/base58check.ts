// Base58Check encode/decode (Bitcoin alphabet, double-SHA256 checksum).
// Pure, dependency-free. Used to validate badge strings locally before any
// network call; parsing a badge into (contract, tokenId) is delegated to the
// official MCP `parse_token_address` tool — the byte layout is NOT re-implemented
// here on purpose (see BUILD-PREP: do not guess protocol layouts).

import { createHash } from "node:crypto";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const INDEX = new Map([...ALPHABET].map((c, i) => [c, BigInt(i)]));

function sha256(b: Uint8Array): Buffer {
  return createHash("sha256").update(b).digest();
}

export function base58Decode(s: string): Uint8Array | null {
  if (typeof s !== "string" || s.length === 0) return null;
  let n = 0n;
  for (const ch of s) {
    const v = INDEX.get(ch);
    if (v === undefined) return null;
    n = n * 58n + v;
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.push(Number(n & 0xffn));
    n >>= 8n;
  }
  bytes.reverse();
  let leading = 0;
  while (leading < s.length && s[leading] === "1") leading++;
  const out = new Uint8Array(leading + bytes.length);
  out.set(bytes, leading);
  return out;
}

export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  let leading = 0;
  while (leading < bytes.length && bytes[leading] === 0) leading++;
  return "1".repeat(leading) + out;
}

/** Decode a Base58Check string; returns the payload bytes or null if the
 *  alphabet or the 4-byte double-SHA256 checksum does not validate. */
export function base58CheckDecode(s: string): Uint8Array | null {
  const raw = base58Decode(s);
  if (!raw || raw.length < 5) return null;
  const payload = raw.subarray(0, raw.length - 4);
  const checksum = raw.subarray(raw.length - 4);
  const expected = sha256(sha256(payload)).subarray(0, 4);
  for (let i = 0; i < 4; i++) if (checksum[i] !== expected[i]) return null;
  return new Uint8Array(payload);
}

export function base58CheckEncode(payload: Uint8Array): string {
  const checksum = sha256(sha256(payload)).subarray(0, 4);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload);
  full.set(checksum, payload.length);
  return base58Encode(full);
}

export function isBase58Check(s: string): boolean {
  return base58CheckDecode(s) !== null;
}
