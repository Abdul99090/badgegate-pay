# Agent Cards — drafts

These are **drafts**. The final cards are generated with the registry's
`build_agent_card` tool once Muhammad's Concordium account exists (the card's
hashing identity includes the real `agent_uri` and `owner_account`), then
hosted byte-exact and anchored on-chain via `build_set_agent_uri`.

Rules that apply to the final cards (BUILD-PREP §2.4 / §5 steps 7–11):

- Host the exact bytes; SHA-256 of the *served* bytes is the on-chain
  `metadata_hash`. Any edit = re-host at a versioned URL + new `setAgentURI`.
- After registration, insert the registry-issued badge `extension` into
  `capabilities.extensions` and the `registrations_entry` into
  `registrations` (both from `GET /v1/get-badge-JSON/{badge}`), then re-anchor.
- The badge extension never goes at the top level.

Placeholders below (`OWNER_ACCOUNT_TBD`, `badgegate.example`) are replaced at
registration time — do not register with them in place.
