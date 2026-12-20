# What a paid call costs

How the gateway decides whether a request to `/api/:id/*` is served, whether
the caller is asked to pay, how much, and whether the payment settles.

This page is checked against `server/src/middleware/apiPaywall.ts`,
`server/src/routes/apis.ts` and `server/src/routes/apis.proxy.test.ts`. If a
change to those files changes this behaviour, update this page in the same
PR.

## The short version

**A call to a listed API is paid with one x402 payment, in USDC, to the API's
`walletAddress`, unless a proven wallet is covered by a pass, free quota or a
signed credit spend, or the provider is calling their own API. The price is
the most specific matching per-endpoint price rule, or the API's default
`price`. The payment settles only when the response status is below 400.**

The price never depends on who the caller is or how many calls they have
made. There are no volume tiers (see [below](#volume-tiers-not-built)).

### Pricing and access mechanisms

| Mechanism                        | On `main` | Where                                                             |
| -------------------------------- | --------- | ----------------------------------------------------------------- |
| Payer allowlist / denylist       | Yes       | `checkPayerAllowDeny`, `checkPayerAccess`, `spendSignedApiCredit` |
| Owner sandbox (`X-Provider-Key`) | Yes       | `checkPayerAccess` (#229)                                         |
| Passes (time-limited access)     | Yes       | `checkPayerAccess` (#30), bought via `POST /api/:id/pass`         |
| Free quota (`freeCallsPerDay`)   | Yes       | `checkPayerAccess` (#32)                                          |
| Prepaid credits                  | Yes       | `spendSignedApiCredit` (`X-Credit-*` signed headers)              |
| Price rules (method + path)      | Yes       | `resolveApiPrice` over `apis.priceRules`                          |
| Default price (`apis.price`)     | Yes       | `resolveApiPrice` fallback                                        |
| Monthly volume tiers             | **No**    | Removed; see [Volume tiers](#volume-tiers-not-built)              |

Passes, free quota and allow/deny lists only use a wallet the caller has
**proven** control of: a signed `X-Access-*` request or a signed x402 payment
(`lib/payerAccessProof.ts`, #276). A payment header that only names a wallet
is ignored for these decisions, because addresses are public.

### Volume tiers (not built)

#269 added monthly volume tiers inside `buildMiddleware`. That code read
`api.price_rules` (the database column name, not the schema's `priceRules`
field), so it never ran, and it counted calls by the payer named in an
**unverified** payment header, so a forged header could have picked a cheaper
tier. It has been removed; `resolveApiPrice` takes only the API, method and
path.

Tiers may be added later only if they:

1. live in `priceRules` (or a sibling field) rather than in the x402
   middleware,
2. count usage by a payer proven with `verifiedPayerFromRequest`, never by
   `payerFromPayment`, and
3. add their step to the decision order below, with a test.

## Decision order

Steps run top to bottom. The first step that responds ends the request.

```mermaid
flowchart TD
    A([ANY /api/:id/*]) --> B{API exists<br/>and listed?}
    B -- no --> B1[404 API not found<br/>no payment asked]
    B -- yes --> C{Method in<br/>allowedMethods?}
    C -- no --> C1[405 + Allow header<br/>no payment asked]
    C -- yes --> D{Body within<br/>PROXY_MAX_REQUEST_BODY?}
    D -- no --> D1[500<br/>no payment asked]
    D -- yes --> E{Valid x402 payment<br/>for resolved price to<br/>apis.walletAddress?}
    E -- no --> E1[402 Payment Required<br/>PAYMENT-REQUIRED header]
    E -- yes, verified --> F{Path safe?}
    F -- no --> F1[400 Invalid path]
    F -- yes --> G[Forward to upstream]
    G --> H{Upstream outcome}
    H -- blocked / network / too large --> H1[502]
    H -- timeout --> H2[504]
    H -- answered --> H3[Upstream status]
    F1 --> S{Final status < 400?}
    H1 --> S
    H2 --> S
    H3 --> S
    S -- yes --> S1([Settle resolved price<br/>charged = true])
    S -- no --> S2([Settlement cancelled<br/>charged = false])
```

| #   | Step                | Code                                 | Result if it stops here                                      | Caller pays?  |
| --- | ------------------- | ------------------------------------ | ------------------------------------------------------------ | ------------- |
| 1   | Look up API         | `loadProxiedApi`                     | `404` if missing or `listed = false`                         | Not asked     |
| 2   | Check method        | `loadProxiedApi`                     | `405` with `Allow: <allowedMethods>`                         | Not asked     |
| 3   | Validate path       | `validateProxyPath`                  | `400 Invalid path` (`..`, encoded `/`)                       | Not asked     |
| 4   | Read body           | `express.raw({ limit })`             | Error if over `PROXY_MAX_REQUEST_BODY`                       | Not asked     |
| 5   | Allow / deny (x402) | `checkPayerAllowDeny`                | `403` for a signed payer on the deny list / off allow list   | Not asked     |
| 6   | Proven-payer access | `checkPayerAccess`                   | `401` bad access signature, `403` allow/deny; else see 6a–c  | —             |
| 6a  | Owner sandbox       | `checkPayerAccess`                   | Matching `X-Provider-Key` skips payment                      | No            |
| 6b  | Active pass         | `checkPayerAccess`                   | Proven payer with an active pass skips payment               | No (pass)     |
| 6c  | Free quota          | `checkPayerAccess`                   | Proven payer under `freeCallsPerDay` (UTC day) skips payment | No            |
| 7   | Idempotency         | `proxyIdempotency`                   | Replays a stored response for a repeated key                 | —             |
| 8   | Prepaid credit      | `spendSignedApiCredit`               | Valid `X-Credit-*` signature spends one call of credit       | From credit   |
| 9   | Require payment     | `apiPaywall` → `@x402/express`       | `402` with the resolved price, payee, network, scheme        | Asked         |
| 10  | Call upstream       | `proxyHandler`                       | `502` / `504` on failure, else upstream status and body      | Only if < 400 |
| 11  | Record call         | `res.on("finish")` → `recordApiCall` | Row in `api_calls`, `charged = status < 400`                 | —             |

Step 9 is skipped when an earlier step already covered the call
(`res.locals.ownerSandbox`, `passId`, `freeCall` or `creditPayer`). The diagram
above shows the x402 path (step 9) only.

The whole request is also bounded by `REQUEST_TIMEOUT_MS` (30 s). If that
fires, the caller gets `503` and is not charged.

### Where the price comes from

- `price`, `priceRules` and `walletAddress` are read from the `apis` row **on
  every request**. `loadProxiedApi` does not cache.
- `resolveApiPrice(api, method, path)` picks the price: among `priceRules`
  whose `method` matches and whose `pathPattern` matches the proxied path, the
  rule with the fewest `*` wildcards wins, then the longest literal pattern.
  With no matching rule, `apis.price` is used. The payer and their usage play
  no part.
- `apiPaywall` caches one x402 middleware per `id:price:network`, with the
  price resolved per request before the cache lookup, so a price change
  applies to the very next request. The payee is not part of the key: after a
  `walletAddress` change, a price that was already cached keeps paying the old
  address until the process restarts (`clearApiPaywallCache` is not called on
  update).
- `amount` in `api_calls` is the price at the time of the call. Revenue in
  `GET /apis/:id/stats` sums `amount` for charged rows only.

## Examples

API `wx1` is listed with `price: "0.01"`, `allowedMethods: ["GET"]`, and the
upstream is `https://weather.example/v1`.

| Request                                  | What happens                                                                 | Charged   |
| ---------------------------------------- | ---------------------------------------------------------------------------- | --------- |
| `GET /api/wx1/today`, no payment         | `402` with price `0.01`                                                      | —         |
| `GET /api/wx1/today`, valid payment      | Forwarded to `/v1/today`; upstream `200`                                     | 0.01 USDC |
| `GET /api/wx1/today`, valid payment      | Upstream `404`                                                               | 0         |
| `GET /api/wx1/today`, valid payment      | Upstream `302` to `https://weather.example/v1/x` (rewritten to `/api/wx1/x`) | 0.01 USDC |
| `GET /api/wx1/slow`, valid payment       | Upstream takes longer than 15 s → `504`                                      | 0         |
| `GET /api/wx1/huge`, valid payment       | Body over 10 MiB → `502`                                                     | 0         |
| `GET /api/wx1/..%2Fadmin`, valid payment | `400 Invalid path`, upstream never called                                    | 0         |
| `POST /api/wx1/today`                    | `405`, `Allow: GET`; no `402` is ever sent                                   | —         |
| `GET /api/wx1/today` after owner unlists | `404`                                                                        | —         |
| Owner changes price to `0.02`            | Next request's `402` asks for `0.02`                                         | —         |

Redirects (3xx) are below 400, so they are charged. The gateway does not
follow them.

## Test coverage

| Behaviour                                | Test (`server/src/routes/apis.proxy.test.ts`)                    |
| ---------------------------------------- | ---------------------------------------------------------------- |
| 404 for unknown API                      | `returns 404 for unknown APIs`                                   |
| 405 before any payment                   | `rejects methods the provider does not allow before any payment` |
| Successful call recorded `charged: true` | `forwards method, path, query and body, injects the secret, …`   |
| Upstream 5xx recorded `charged: false`   | `passes upstream errors through as uncharged calls`              |
| Oversize → 502, slow → 504               | `maps oversize and slow upstream responses to 502/504`           |
| Path traversal refused                   | `buildUpstreamUrl › refuses traversal and smuggled separators`   |

**Gaps:** these tests replace `apiPaywall` with a pass-through, so the `402`
response and the settle/cancel step (steps 4 and 7) are not covered here.
They depend on `@x402/express` and a facilitator. An integration test against
a mock facilitator would close the gap. Unlisted APIs (step 1 with
`listed = false`) and oversize request bodies (step 3) also have no test.

## See also

- [ADR 0001: Settle after response](adr/0001-settle-after-response.md)
- [ADR 0002: Buffer upstream responses](adr/0002-buffer-upstream-responses.md)
- [x402 sequence diagram](x402-sequence-diagram.md)
