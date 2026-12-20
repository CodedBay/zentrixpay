# Local Setup Guide

This guide takes you from a fresh clone to a running gateway server and web app. ZentrixPay uses **Stellar testnet** — no real funds are needed or at risk.

## 1. Prerequisites

- **Node.js 20+**
- **pnpm** (`corepack enable`, or `npm i -g pnpm`)
- A **Postgres** database — a local instance, Docker (`docker compose up -d`), or a hosted one such as [Supabase](supabase-setup.md)

## 2. Clone and install

```bash
git clone <your-fork-url> zentrixpay
cd zentrixpay
pnpm install
```

## 3. Environment variables

1. Copy the example file:
   ```bash
   cp server/.env.example server/.env
   ```
2. In `server/.env`, set:
   - **`DATABASE_URL`** — your Postgres connection string.
   - **`UPSTREAM_SECRET_KEY`** — 64 hex characters, used to encrypt providers' upstream secrets. Generate one with `openssl rand -hex 32`.

`server/src/config.ts` still validates a few variables left over from the old resource vault (`PAY_TO`, `AGENT_SECRET_KEY`, `VAULT_REGISTRY_CONTRACT_ID`, `REGISTRY_CONTRACT_ID`, `REGISTRY_SECRET_KEY`, `OPENROUTER_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`). The gateway does not use them, so the placeholder values in `server/.env.example` are enough — just don't delete those lines.

For every variable, see [Server environment variables](server-env.md). **Never commit `server/.env`.**

## 4. Database

Run the migrations:

```bash
make migrate
```

Then load a demo publisher and four listed APIs that point at the local mock
upstream, so the catalog is populated and callable straight away:

```bash
pnpm mock-upstream   # serves /echo, /slow, /large and /error on :8787 (leave it running)
pnpm seed            # idempotent; re-run any time
```

The seeded APIs proxy to `127.0.0.1`, so also set
`PROXY_ALLOW_PRIVATE_UPSTREAMS=true` in `server/.env`. The demo publisher's API
key is `zp_dev_seed_key` (override with `SEED_PUBLISHER_API_KEY`); set
`SEED_WALLET_ADDRESS` to receive test payments in your own wallet.

## 5. Run

Start the server (`:4021`) and the web app (`:5173`):

```bash
make dev
```

Check it is up:

```bash
curl -s http://localhost:4021/health
```

## 6. Try it end to end

You need a testnet wallet with XLM and USDC for both sides — see the [Stellar testnet funding guide](stellar-testnet-funding.md). Then follow the [Provider Quickstart](provider-quickstart.md) against `http://localhost:4021` to register as a provider, add an API and make your first paid call.

When testing against an upstream on your own machine, set `PROXY_ALLOW_PRIVATE_UPSTREAMS=true` — by default the gateway refuses to proxy to private or loopback addresses.

## Troubleshooting

- **Wallet connection issues:** [Wallet Connection Troubleshooting](wallet-connection-troubleshooting.md)
- **x402 payment or signing failures:** [x402 Payment Troubleshooting](x402-payment-troubleshooting.md)

---

## Common tasks cheat sheet

### pnpm scripts

| Command              | What it does                                                                  |
| -------------------- | ----------------------------------------------------------------------------- |
| `pnpm install`       | Install all workspace dependencies                                            |
| `make dev`           | Start the server (`:4021`) and web app (`:5173`) in watch mode                |
| `make migrate`       | Apply pending database migrations                                             |
| `pnpm mock-upstream` | Start the local mock upstream on `:8787` (echo, slow, large, error endpoints) |
| `pnpm seed`          | Seed a demo publisher and four APIs (idempotent)                              |
| `pnpm test`          | Run all unit tests across the monorepo                                        |
| `pnpm lint`          | Lint all TypeScript packages                                                  |
| `pnpm typecheck`     | Type-check all TypeScript packages                                            |
| `pnpm build`         | Build every package for production                                            |

### Default ports

| Service          | Port |
| ---------------- | ---- |
| Gateway server   | 4021 |
| Web app (Vite)   | 5173 |
| Mock upstream    | 8787 |
| Postgres (local) | 5432 |

### Quick health checks

```bash
# Is the server up?
curl -s http://localhost:4021/health

# Is the database and RPC ready?
curl -s http://localhost:4021/health/ready

# Prometheus metrics
curl -s http://localhost:4021/metrics | grep http_request
```

### Useful one-liners

```bash
# Reset and re-seed the database (dev only)
make migrate && pnpm seed

# Tail server logs with jq (pino JSON)
pnpm dev:server | pino-pretty

# Generate a valid UPSTREAM_SECRET_KEY
openssl rand -hex 32

# Check which pnpm workspaces exist
pnpm ls -r --depth 0

# Run tests for a single package
pnpm --filter server test
pnpm --filter web test
pnpm --filter mcp test
```

### Troubleshooting tips

- **Port already in use:** run `lsof -ti:4021 | xargs kill` (or `:5173`) to free the port.
- **`PROXY_ALLOW_PRIVATE_UPSTREAMS` needed:** when seeded APIs target `127.0.0.1`, the gateway
  blocks them by default. Set `PROXY_ALLOW_PRIVATE_UPSTREAMS=true` in `server/.env`.
- **Migration fails with "relation already exists":** the migrations are idempotent; `make migrate`
  can be re-run safely. If a migration truly conflicts, check `select * from drizzle.__drizzle_migrations` to see which ones have been applied.
- **Web app shows stale data:** Vite's dev server hot-reloads automatically, but if something looks
  wrong, stop the process and re-run `make dev`.
- **Freighter extension not detected:** make sure the extension is installed in the browser used to
  open `:5173` and that it is unlocked. See [Wallet Connection Troubleshooting](wallet-connection-troubleshooting.md).
