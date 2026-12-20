# Access control for provider stats and payer call history

Provider stats and payer call history are **private**. Only the publisher that owns
an API can read its stats and call history. Only the payer wallet can read its own
receipts and entitlements. None of these endpoints is public.

Tracking issues: [#277](https://github.com/anitajordan22244-afk/zentrixpay/issues/277),
[#281](https://github.com/anitajordan22244-afk/zentrixpay/issues/281),
[#328](https://github.com/anitajordan22244-afk/zentrixpay/issues/328),
[#330](https://github.com/anitajordan22244-afk/zentrixpay/issues/330),
[#332](https://github.com/anitajordan22244-afk/zentrixpay/issues/332).

## Who can read what

| Endpoint                            | Who can read it                 | Credential                                  | Guard (`routeAuthInventory.ts`) |
| ----------------------------------- | ------------------------------- | ------------------------------------------- | ------------------------------- |
| `GET /apis/:id/stats`               | The publisher that owns the API | `x-api-key`                                 | `apiKey`                        |
| `GET /apis/:id/stats/time-series`   | The publisher that owns the API | `x-api-key`                                 | `apiKey`                        |
| `GET /apis/:id/calls.csv`           | The publisher that owns the API | `x-api-key`                                 | `apiKey`                        |
| `GET /publishers/me/analytics`      | The publisher (all of its APIs) | `x-api-key`                                 | `apiKey`                        |
| `GET /payers/:address/calls`        | The wallet named in `:address`  | `X-Wallet-Timestamp` + `X-Wallet-Signature` | `walletSignature`               |
| `GET /payers/:address/entitlements` | The wallet named in `:address`  | `X-Wallet-Timestamp` + `X-Wallet-Signature` | `walletSignature`               |

No other role can read these today. There is no admin or operator API override.
Operators who need the data for support or incidents read it from the database
directly.

The old unauthenticated duplicate `GET /:id/stats` was removed (#277). It now returns `404`.
`server/src/routes/apis.strayStats.test.ts` and `server/src/routes/routeAuthInventory.test.ts`
fail if a stats or call-history route ever shows up without a guard.

## Provider endpoints (`x-api-key`)

Send the publisher API key that `POST /publishers` returned, or the key from
`POST /publishers/me/rotate-key`:

```bash
curl -s "$BASE/apis/$API_ID/stats?limit=20" -H "x-api-key: $API_KEY"
curl -s "$BASE/apis/$API_ID/stats/time-series?days=30" -H "x-api-key: $API_KEY"
curl -s "$BASE/apis/$API_ID/calls.csv" -H "x-api-key: $API_KEY" -o calls.csv
```

The key must belong to the publisher that owns `:id`. Archived APIs stay readable
by their owner (except `time-series`).

## Payer endpoints (wallet signature)

The payer wallet signs this UTF-8 challenge, one line per field:

```
zentrixpay:wallet-auth
GET
/payers/<address>/calls
<address>
<unix timestamp, seconds>
```

The path does not include the query string. The signature is a base64 Ed25519
signature. Two forms are accepted:

- a raw signature over the message bytes, as made by SDK keypairs;
- a SEP-53 signature, as made by Freighter `signMessage`.

Send the signature with the timestamp:

```
X-Wallet-Timestamp: 1767225600
X-Wallet-Signature: <base64>
```

The timestamp must be within `SIGNATURE_MAX_SKEW_MS` of server time (default 5 minutes).
Method and path are part of the signed message, so a signature made for `/entitlements`
cannot be replayed against `/calls`. The challenge is built in `server/src/lib/walletSignature.ts`.
The web client mirrors it in `web/src/api/entitlements.ts`.

## Errors

| Status | When                                                                                                               | Body (`error`)                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `400`  | `:address` is not a Stellar public key (`G…`), or the stats query is invalid                                       | `address must be a Stellar public key (G...)`, or a validation object                   |
| `401`  | `x-api-key` header missing                                                                                         | `Missing x-api-key header`                                                              |
| `401`  | `x-api-key` does not match any publisher                                                                           | `Invalid API key`                                                                       |
| `401`  | Wallet headers missing                                                                                             | `X-Wallet-Timestamp and X-Wallet-Signature headers are required`, plus a `hint`         |
| `401`  | Timestamp malformed or outside the skew window                                                                     | `X-Wallet-Timestamp must be …` / `… is outside the allowed clock-skew window`           |
| `401`  | Signature malformed, or signed by a wallet other than `:address`                                                   | `X-Wallet-Signature must be …` / `X-Wallet-Signature does not match the wallet`         |
| `404`  | The API does not exist, **or it belongs to another publisher**                                                     | `API not found`                                                                         |
| `429`  | More than `RATE_LIMIT_STATS_IP_MAX` reads per `RATE_LIMIT_STATS_IP_WINDOW_MS` from one IP (default 120 per minute) | `Too many requests` (`code`, `retryAfterSeconds`), with `RateLimit-*` and `Retry-After` |

A valid key for the wrong publisher gets `404`, not `403`. This way a caller
cannot find out which API ids exist. No endpoint here returns `403` today. Clients
should still handle `403` like `401`, in case a future role check uses it.

The limiter runs before authentication, so failed attempts also count against it.
With several server instances, set `REDIS_URL` so all instances share the limit.

Responses carry `Cache-Control: private, no-store`, so shared caches and proxies do
not keep them.

## Client behaviour

- **Web app.** A `401`/`403` from stats, time-series, CSV export or entitlements throws
  an `ApiAuthError` (`web/src/api/authErrors.ts`). The dashboard and the caller
  "Access" view show a message that says how to fix it (re-enter the provider key,
  or re-sign with the right wallet), with a link to this page.
- **MCP server.** `zentrixpay_api_stats` maps `401`, `403`, `404` and `429` to clear
  messages. A `401` means the active profile's API key is missing or invalid.

## Migration notes

Before #277 and #281, provider stats and payer call history could be read without
authentication. Since then:

1. **Stats callers must send `x-api-key`.** Scripts and dashboards that read
   `GET /apis/:id/stats` (or `GET /:id/stats`) anonymously now get `401` (or `404`
   on the removed root path). Use the owning publisher's key.
2. **Payer history callers must sign.** `GET /payers/:address/calls` without
   wallet headers now returns `401`. Sign the challenge above with the payer wallet.
   Anyone who used to read another wallet's receipts can no longer do so.
3. **Rate limits.** These reads are now limited per IP (`RATE_LIMIT_STATS_IP_MAX`,
   `RATE_LIMIT_STATS_IP_WINDOW_MS`; see [server-env.md](server-env.md)). Raise the
   limit if a legitimate integration polls more often.
4. **No caching.** Responses are `private, no-store`. A CDN that used to cache them
   now forwards every request.

## Related

- [API examples](api-examples.md)
- [Request signatures](request-signature.md) (owner write requests)
- [Call retention](api-call-retention.md)
- [Mainnet readiness checklist](mainnet-deployment-checklist.md), section "Paid access and private data"
