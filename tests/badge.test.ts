import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base58CheckDecode,
  base58CheckEncode,
  isBase58Check,
} from "../src/core/base58check.ts";
import { parseBadgeString, toCaip19 } from "../src/core/badge.ts";

// Real testnet badge (token 0 of CIS-8004 <12802,0>), observed live 19 Nov 2026.
const REAL_BADGE = "JyP9TtQC3HCNrTYR3sc2T";
const TESTNET_GENESIS_PREFIX = "4221332d34e1694168c2a0c0b3fd0f27";

test("base58check round-trips", () => {
  const payload = new Uint8Array([1, 2, 3, 4, 5, 250, 0, 99]);
  const enc = base58CheckEncode(payload);
  assert.deepEqual(base58CheckDecode(enc), payload);
});

test("real testnet badge is valid Base58Check", () => {
  assert.equal(isBase58Check(REAL_BADGE), true);
  assert.deepEqual(parseBadgeString(REAL_BADGE), {
    short: REAL_BADGE,
    genesisPrefix: null,
  });
});

test("corrupted badge fails checksum", () => {
  const bad = REAL_BADGE.slice(0, -1) + (REAL_BADGE.endsWith("T") ? "S" : "T");
  assert.equal(isBase58Check(bad), false);
  assert.equal(parseBadgeString(bad), null);
});

test("CAIP-19 form parses to the same short badge", () => {
  const caip = `ccd:${TESTNET_GENESIS_PREFIX}/cis-2:${REAL_BADGE}`;
  assert.deepEqual(parseBadgeString(caip), {
    short: REAL_BADGE,
    genesisPrefix: TESTNET_GENESIS_PREFIX,
  });
  assert.equal(toCaip19(REAL_BADGE, TESTNET_GENESIS_PREFIX), caip);
});

test("garbage input is rejected without throwing", () => {
  assert.equal(parseBadgeString(""), null);
  assert.equal(parseBadgeString("not a badge!!"), null);
  assert.equal(parseBadgeString("1111"), null);
});
