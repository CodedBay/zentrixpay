# Mainnet Readiness Checklist for the ZentrixPay Proxy

> Work through every item before pointing `STELLAR_NETWORK=mainnet` at real funds.
> The server enforces some of these checks at startup (marked **enforced**); the
> rest are operational reminders that cannot be machine-verified.

---

## 1. Network configuration

- [ ] `STELLAR_NETWORK` is set to `mainnet`.
- [ ] `NETWORK` matches the x402 mainnet network identifier (e.g. `base`).
- [ ] `SOROBAN_RPC_URL` points at a mainnet Soroban RPC node (not `testnet`).
- [ ] `FACILITATOR_URL` points at a mainnet x402 facilitator (not the testnet default).
- [ ] `USDC_CONTRACT_ID` is the **mainnet** USDC-on-Stellar SAC contract ID.
- [ ] `VAULT_REGISTRY_CONTRACT_ID` is the mainnet vault-registry contract ID.
- [ ] `REGISTRY_CONTRACT_ID` is the mainnet registry contract ID.

## 2. Key management

- [ ] `AGENT_SECRET_KEY` is a **mainnet** Stellar secret key (starts with `S`), not the testnet key.
- [ ] `REGISTRY_SECRET_KEY` is a funded mainnet deployer/owner secret key.
- [ ] **`UPSTREAM_SECRET_KEYS`** (or `UPSTREAM_SECRET_KEY`) is set; upstream API secrets
      **cannot** be stored without it.
- [ ] All secret keys are injected via a secrets manager (Vault, AWS Secrets Manager, etc.) —
      never hard-coded in environment files committed to the repository.
- [ ] Key rotation plan is in place: old key ids remain in `UPSTREAM_SECRET_KEYS` until
      all stored ciphertexts are re-encrypted with the new active key
      (`pnpm tsx server/scripts/reencrypt-secrets.ts`).

## 3. USDC contract and payment settings

- [ ] `PAY_TO` is the production platform wallet address, verified on-chain.
- [ ] `VERIFICATION_PRICE` is reviewed and set to the correct USD amount for mainnet traffic.
- [ ] Per-API `price` values are confirmed in USDC (not test amounts).

## 4. SSRF and upstream safety **(enforced)**

- [ ] `PROXY_ALLOW_PRIVATE_UPSTREAMS` is **not** set to `true` in any mainnet deployment.
      The server will **refuse to start** if this is misconfigured on mainnet.
- [ ] Outbound IP allowlisting is in place at the network layer as a defence-in-depth measure.

## 5. Rate limits and resource caps

- [ ] `RATE_LIMIT_VERIFY_IP_MAX` and wallet-based limits are sized for expected mainnet traffic.
- [ ] `RATE_LIMIT_STATS_IP_MAX` is sized for provider dashboards and payer history polling (see section 9).
- [ ] `PROXY_MAX_RESPONSE_BYTES` and per-API `maxResponseBytes` are reviewed.
- [ ] `PROXY_MAX_REQUEST_BODY` is appropriate (default 5 MB).

## 6. Database and infrastructure

- [ ] `DATABASE_URL` points at a production Postgres instance with daily backups.
- [ ] `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` are production credentials.
- [ ] Supabase storage bucket (`SUPABASE_STORAGE_BUCKET`) is a production bucket with
      access policies set.
- [ ] Drizzle migrations have been run against the production database
      (`pnpm --filter @zentrixpay/server db:migrate`).

## 7. Observability

- [ ] `SENTRY_DSN` is set so unhandled errors are captured.
- [ ] `METRICS_TOKEN` is set and the `/metrics` endpoint is not publicly reachable.
- [ ] Structured logs are shipped to a log aggregation service.
- [ ] Alerting is configured for: payment failures, upstream errors (5xx rate), DB pool exhaustion.

## 8. TLS and secrets scanning

- [ ] The server is behind a TLS-terminating reverse proxy or load balancer.
- [ ] `BASE_URL` uses `https://`.
- [ ] `WEB_APP_URL` uses `https://`.
- [ ] Secret scanning (gitleaks) passes on the final commit: `make secrets-scan`.

## 9. Paid access and private data

Run these against the deployed instance before launch. They check the paid-access
and access-control fixes until the tracking issues are fully closed:
[#275](https://github.com/anitajordan22244-afk/zentrixpay/issues/275),
[#276](https://github.com/anitajordan22244-afk/zentrixpay/issues/276),
[#277](https://github.com/anitajordan22244-afk/zentrixpay/issues/277),
[#281](https://github.com/anitajordan22244-afk/zentrixpay/issues/281),
[#328](https://github.com/anitajordan22244-afk/zentrixpay/issues/328).
Use a test API you own (`$API_ID`, `$API_KEY`), a second publisher's key (`$OTHER_KEY`),
and any payer wallet (`$PAYER`).

### Payment proof for passes, credits and free quota

- [ ] **Forged pass purchase is refused.** `POST $BASE/api/$API_ID/pass` with a made-up
      `X-Payment` header returns `402`. No row is added to `api_passes`.
- [ ] **A pass holder's address alone does not skip payment.** Give a wallet an active pass.
      A request that only names that wallet in an unsigned or unsettled payment header gets
      `402`. The upstream sees no request.
- [ ] **Free daily quota needs proof of wallet control.** On an API with
      `freeCallsPerDay > 0`, a call that claims a random address without a valid payment
      signature gets `402`. The quota counter for that address does not change.
- [ ] **Credit spends cannot be replayed.** Repeat the same signed credit-spend request
      (`X-ZentrixPay-Use-Credits` with the same nonce): the balance goes down by one only,
      and the repeat is refused. Send the same signature to a different path: it is refused.
- [ ] **Passes and credits come from settled payments only.** Every new `api_passes` row
      has a `tx_hash` you can find on Stellar Expert. Every `purchase` entry in
      `api_credit_ledger` has a `reference` that matches a settled payment.
- [ ] `server/src/paywall.security.test.ts` passes on the commit you deploy.

### Provider stats and payer history access control

- [ ] **Stats need a key:**
      `curl -i $BASE/apis/$API_ID/stats` and `…/stats/time-series` return `401`.
- [ ] **Stats are owner-only:**
      `curl -i $BASE/apis/$API_ID/stats -H "x-api-key: $OTHER_KEY"` returns `404`
      (not `200`, and not data). The same goes for `…/stats/time-series` and `…/calls.csv`.
- [ ] **The owner can still read:** the same requests with `$API_KEY` return `200`,
      with `Cache-Control: private, no-store`.
- [ ] **The old root path is gone:** `curl -i $BASE/$API_ID/stats` returns `404`.
- [ ] **Payer history needs the payer's signature:**
      `curl -i $BASE/payers/$PAYER/calls` and `…/entitlements` return `401`.
      A signature from a different wallet also returns `401` (`does not match the wallet`).
- [ ] **Rate limits are set:** `RATE_LIMIT_STATS_IP_MAX` / `RATE_LIMIT_STATS_IP_WINDOW_MS`
      are sized for your dashboard traffic. `REDIS_URL` is set when you run more than one
      instance, so all instances share the limit.
- [ ] **No shared cache keeps private data:** your CDN or reverse proxy does not cache
      `/apis/*/stats*`, `/apis/*/calls.csv` or `/payers/*`.
- [ ] `server/src/routes/routeAuthInventory.test.ts` passes: every route has its declared guard.
- [ ] The web dashboard shows a clear sign-in message (not a blank panel) when the provider
      key is wrong. The caller "Access" view does the same when the wallet signature is refused.

See [Stats and history auth](stats-and-history-auth.md) for the full access rules and error codes.

## 10. Final smoke test

- [ ] `pnpm --filter @zentrixpay/server test:e2e:mainnet` passes (or the equivalent
      mainnet smoke script).
- [ ] A manual curl confirms a live paid call through the proxy settles correctly.
- [ ] `GET /.well-known/x402` returns the expected discovery index.

---

_Last updated: 2026-10_ — update this file whenever deployment requirements change.
