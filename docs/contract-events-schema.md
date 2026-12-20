# Contract events schema

This document describes every event emitted by the ZentrixPay on-chain
contracts. It is the reference for off-chain indexers, block explorers, and
integrators that need to consume these events without reading contract source.

Both contracts emit Soroban contract events. Each event has:

- **Topics** — a tuple of `Val` encoded on-chain. Topic[0] is always the event
  name as a `Symbol` (8-character `symbol_short!`). Additional topics carry
  indexed identifiers.
- **Data** — a `Val`-encoded payload. The shape varies per event and is
  described below.

Prices are always in USDC base units with **7 decimal places**
(e.g. `1_000_000` = 0.1 USDC). Addresses are Stellar `Address` values
(G-address or contract address). Strings are Soroban `String` values.

---

## vault-registry contract

### Resource lifecycle

#### `register`

Emitted when a resource is first anchored on-chain.

| Field    | Type                        |
| -------- | --------------------------- |
| topic[0] | `Symbol("register")`        |
| topic[1] | `String` — resource `id`    |
| data     | `RegisterEvent` (see below) |

`RegisterEvent` fields:

| Field          | Type             | Description                                   |
| -------------- | ---------------- | --------------------------------------------- |
| `id`           | `String`         | Resource identifier                           |
| `creator`      | `Address`        | Creator's Stellar address                     |
| `price`        | `i128`           | Initial price in USDC base units (7 decimals) |
| `metadata`     | `String`         | IPFS CID or other metadata pointer            |
| `listed`       | `bool`           | Always `true` on register                     |
| `tags`         | `Vec<String>`    | Normalized discovery tags                     |
| `content_hash` | `Option<String>` | Optional SHA-256 of the content, hex-encoded  |

#### `regmemo`

Emitted alongside `register` when the caller supplies a memo hash.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("regmemo")`      |
| topic[1] | `String` — resource `id` |
| data     | `BytesN<32>` — memo hash |

#### `setlisted`

Emitted when a resource's listed status changes.

| Field    | Type                          |
| -------- | ----------------------------- |
| topic[0] | `Symbol("setlisted")`         |
| topic[1] | `String` — resource `id`      |
| data     | `(bool, bool)` — `(old, new)` |

#### `freeze`

Emitted when a resource is frozen by its creator.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("freeze")`       |
| topic[1] | `String` — resource `id` |
| data     | `()` (empty)             |

#### `reactive`

Emitted when a frozen resource is re-activated.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("reactive")`     |
| topic[1] | `String` — resource `id` |
| data     | `()` (empty)             |

#### `emdelist`

Emitted by an emergency delist (admin action, distinct from a creator delist).

| Field    | Type                               |
| -------- | ---------------------------------- |
| topic[0] | `Symbol("emdelist")`               |
| topic[1] | `String` — resource `id`           |
| data     | `EmergencyDelistEvent` (see below) |

`EmergencyDelistEvent` fields:

| Field    | Type      | Description                    |
| -------- | --------- | ------------------------------ |
| `id`     | `String`  | Resource identifier            |
| `admin`  | `Address` | Admin who performed the delist |
| `reason` | `String`  | Human-readable reason          |

---

### Pricing

#### `setprice`

Emitted when a resource's price changes. Not emitted if the new price equals the current price.

| Field    | Type                       |
| -------- | -------------------------- |
| topic[0] | `Symbol("setprice")`       |
| data     | `PriceUpdated` (see below) |

`PriceUpdated` fields:

| Field       | Type      | Description                  |
| ----------- | --------- | ---------------------------- |
| `id`        | `String`  | Resource identifier          |
| `old_price` | `i128`    | Previous price (7 decimals)  |
| `new_price` | `i128`    | New price (7 decimals)       |
| `updater`   | `Address` | Address that made the change |

---

### Metadata

#### `updmeta`

Emitted when a resource's metadata pointer is updated.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("updmeta")`      |
| topic[1] | `String` — resource `id` |
| data     | `MetadataUpdateEvent`    |

`MetadataUpdateEvent` fields:

| Field          | Type     | Description               |
| -------------- | -------- | ------------------------- |
| `id`           | `String` | Resource identifier       |
| `old_metadata` | `String` | Previous metadata pointer |
| `new_metadata` | `String` | New metadata pointer      |

#### `setptrs`

Emitted when a resource's settlement pointers (wallet, contract, etc.) are updated.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("setptrs")`      |
| topic[1] | `String` — resource `id` |
| data     | Settlement record struct |

---

### Tags

#### `settags`

Emitted when a resource's discovery tags are replaced.

| Field    | Type                                        |
| -------- | ------------------------------------------- |
| topic[0] | `Symbol("settags")`                         |
| topic[1] | `String` — resource `id`                    |
| data     | `(Vec<String>, Vec<String>)` — `(old, new)` |

---

### Ownership transfer

#### `propose`

Emitted when an ownership transfer is proposed.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("propose")`      |
| topic[1] | `String` — resource `id` |
| data     | Proposal struct          |

#### `transfer`

Emitted when an ownership transfer completes (both direct and terms-based).

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("transfer")`     |
| topic[1] | `String` — resource `id` |
| data     | `TransferWithTermsEvent` |

`TransferWithTermsEvent` fields:

| Field               | Type                 | Description                               |
| ------------------- | -------------------- | ----------------------------------------- |
| `id`                | `String`             | Resource identifier                       |
| `previous_owner`    | `Address`            | Former owner                              |
| `new_owner`         | `Address`            | New owner                                 |
| `terms_hash`        | `Option<BytesN<32>>` | Hash of the transfer terms, if any        |
| `attestation_reset` | `bool`               | Whether the buyer attestation was cleared |

#### `cancel`

Emitted when a pending transfer proposal is cancelled.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("cancel")`       |
| topic[1] | `String` — resource `id` |
| data     | `Address` — creator      |

---

### Settlement

#### `settle`

Emitted when a payment is settled on-chain against a resource.

| Field    | Type                          |
| -------- | ----------------------------- |
| topic[0] | `Symbol("settle")`            |
| topic[1] | `String` — receipt identifier |
| data     | Settlement receipt struct     |

#### `anchrfail`

Emitted when an on-chain anchor operation fails (e.g. price mismatch during settlement).

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("anchrfail")`    |
| topic[1] | `String` — resource `id` |
| data     | Failure reason struct    |

---

### Moderation / flagging

#### `flag`

Emitted when a resource is flagged by a moderator.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("flag")`         |
| topic[1] | `String` — resource `id` |
| data     | `FlagEvent`              |

`FlagEvent` fields:

| Field       | Type      | Description                        |
| ----------- | --------- | ---------------------------------- |
| `id`        | `String`  | Resource identifier                |
| `moderator` | `Address` | Moderator who flagged the resource |
| `reason`    | `String`  | Human-readable reason              |

#### `unflag`

Emitted when a flag is removed.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("unflag")`       |
| topic[1] | `String` — resource `id` |
| data     | `String` — resource `id` |

#### `flagrsn`

Emitted when a flag reason hash is recorded.

| Field    | Type                                          |
| -------- | --------------------------------------------- |
| topic[0] | `Symbol("flagrsn")`                           |
| topic[1] | `String` — resource `id`                      |
| data     | `(Address, BytesN<32>)` — `(moderator, hash)` |

---

### Royalties

#### `setroyal`

Emitted when a resource's royalty recipient changes.

| Field    | Type                                                |
| -------- | --------------------------------------------------- |
| topic[0] | `Symbol("setroyal")`                                |
| topic[1] | `String` — resource `id`                            |
| data     | `(Option<Address>, Option<Address>)` — `(old, new)` |

---

### Verification

#### `verify`

Emitted when a resource's ownership verification is updated.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("verify")`       |
| topic[1] | `String` — resource `id` |
| data     | Verification record      |

---

### Admin / governance

#### `setadmin`

Emitted when the contract admin is changed or set.

| Field    | Type                  |
| -------- | --------------------- |
| topic[0] | `Symbol("setadmin")`  |
| data     | `Address` — new admin |

#### `nomadmin`

Emitted when an admin nomination is made.

| Field    | Type                        |
| -------- | --------------------------- |
| topic[0] | `Symbol("nomadmin")`        |
| data     | `Address` — nominated admin |

#### `accadmin`

Emitted when a nominated admin accepts the role.

| Field    | Type                  |
| -------- | --------------------- |
| topic[0] | `Symbol("accadmin")`  |
| data     | `Address` — new admin |

#### `setrecov`

Emitted when the recovery admin is set.

| Field    | Type                               |
| -------- | ---------------------------------- |
| topic[0] | `Symbol("setrecov")`               |
| data     | `Option<Address>` — recovery admin |

#### `recover`

Emitted when admin recovery completes.

| Field    | Type                                      |
| -------- | ----------------------------------------- |
| topic[0] | `Symbol("recover")`                       |
| data     | `(Address, Address)` — `(old, new)` admin |

#### `pause`

Emitted when the contract is paused or unpaused.

| Field    | Type                                    |
| -------- | --------------------------------------- |
| topic[0] | `Symbol("pause")`                       |
| topic[1] | `Address` — admin who toggled the state |
| data     | `(bool, Address)` — `(paused, admin)`   |

#### `setfee`

Emitted when the platform fee configuration is updated.

| Field    | Type               |
| -------- | ------------------ |
| topic[0] | `Symbol("setfee")` |
| data     | Fee config struct  |

#### `setdest`

Emitted when the fee destination address changes.

| Field    | Type                        |
| -------- | --------------------------- |
| topic[0] | `Symbol("setdest")`         |
| data     | `Address` — new destination |

#### `netinit`

Emitted when the network is initialized.

| Field    | Type                  |
| -------- | --------------------- |
| topic[0] | `Symbol("netinit")`   |
| data     | `String` — network id |

---

### Verifier management

#### `verrot`

Emitted when a verifier is rotated.

| Field    | Type                     |
| -------- | ------------------------ |
| topic[0] | `Symbol("verrot")`       |
| topic[1] | `Address` — old verifier |
| data     | Rotation details         |

---

### Index maintenance

#### `reindex`

Emitted when the global catalog index is repaired.

| Field    | Type                           |
| -------- | ------------------------------ |
| topic[0] | `Symbol("reindex")`            |
| topic[1] | `u32` — previous count         |
| data     | `u32` — new count after repair |

#### `recrtidx`

Emitted when a creator's index is repaired.

| Field    | Type                 |
| -------- | -------------------- |
| topic[0] | `Symbol("recrtidx")` |
| topic[1] | `Address` — creator  |
| data     | Repair result struct |

#### `retagidx`

Emitted when the tag index is repaired.

| Field    | Type                        |
| -------- | --------------------------- |
| topic[0] | `Symbol("retagidx")`        |
| data     | `u32` — length after repair |

---

### Terms

#### `setterms`

Emitted when transfer terms are set for a resource.

| Field    | Type                      |
| -------- | ------------------------- |
| topic[0] | `Symbol("setterms")`      |
| topic[1] | `Address` — creator       |
| data     | `BytesN<32>` — terms hash |

#### `setregt`

Emitted when global registration terms are set.

| Field    | Type                      |
| -------- | ------------------------- |
| topic[0] | `Symbol("setregt")`       |
| data     | `BytesN<32>` — terms hash |

---

### Settlers

#### `addsettlr`

Emitted when a settler address is added.

| Field    | Type                  |
| -------- | --------------------- |
| topic[0] | `Symbol("addsettlr")` |
| topic[1] | `Address` — settler   |
| data     | Settler details       |

#### `rmsettlr`

Emitted when a settler address is removed.

| Field    | Type                 |
| -------- | -------------------- |
| topic[0] | `Symbol("rmsettlr")` |
| topic[1] | `Address` — settler  |
| data     | Settler details      |

#### `refwin`

Emitted when the refund window is configured.

| Field    | Type                 |
| -------- | -------------------- |
| topic[0] | `Symbol("refwin")`   |
| topic[1] | `Address` — admin    |
| data     | Refund window config |

---

## api-registry contract

The `api-registry` contract is a lightweight registry for API listings. It
emits a subset of the events above.

### `register`

Emitted when an API listing is anchored.

| Field    | Type                                   |
| -------- | -------------------------------------- |
| topic[0] | `Symbol("register")`                   |
| topic[1] | `String` — resource `id`               |
| data     | `(Address, i128)` — `(creator, price)` |

### `setprice`

Same shape as the vault-registry `setprice` event.

| Field    | Type                 |
| -------- | -------------------- |
| topic[0] | `Symbol("setprice")` |
| data     | `PriceUpdated`       |

`PriceUpdated` fields are identical to those in vault-registry (see above).

---

## Indexer notes

- **Topic encoding.** Topics are XDR-encoded `ScVal` values. Decode them with
  the Stellar SDK for your language (`xdr.ScVal.fromXDR()`). Symbols decode
  to plain strings.
- **Event ordering.** Events in a single transaction are ordered by emission
  sequence. Use `ledger_sequence` + `tx_index` + `event_index` as a stable
  sort key.
- **No-op guard.** Several operations (e.g. `setprice` with the same price,
  `set_listed` with the same value) return `Ok` without emitting an event.
  Indexers should not assume every call produces an event.
- **Symbol length.** Soroban `symbol_short!` is capped at 9 characters. All
  event names in this document fit within that limit.

For runbook guidance on request timeouts and other operational concerns, see
[operator-runbook.md](operator-runbook.md).
