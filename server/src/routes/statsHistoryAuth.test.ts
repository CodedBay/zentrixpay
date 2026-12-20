import express from "express";
import request from "supertest";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

// #333: unauthenticated and unauthorized callers must not be able to read a
// provider's stats / call history or a payer's call history. These tests mount
// the real router, so the guards and the ownership check under test are the
// production ones; only the database and the read services are stubbed.

vi.hoisted(() => {
  Object.assign(process.env, {
    NODE_ENV: "test",
    NETWORK: "stellar:testnet",
    USDC_CONTRACT_ID: "CUSDCTESTCONTRACT",
    SOROBAN_RPC_URL: "https://soroban-testnet.example",
    DATABASE_URL: "postgres://stats:stats@127.0.0.1:5432/stats",
    REGISTRY_CONTRACT_ID: "CREGISTRYTESTCONTRACT",
    REGISTRY_SECRET_KEY: "SSTATSTESTSECRET",
  });
});

const h = vi.hoisted(() => ({ results: [] as unknown[][] }));

// Each db.select() chain resolves to the next queued result. For the owner
// routes the order is: apiKeyAuth's publisher lookup, then getOwnedApi's API
// lookup (getApiById).
vi.mock("../db/client.js", () => {
  const select = () => {
    const rows = h.results.shift() ?? [];
    const builder: unknown = new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "then") {
          return (ok: (v: unknown) => unknown, err: (e: unknown) => unknown) =>
            Promise.resolve(rows).then(ok, err);
        }
        return () => builder;
      },
    });
    return builder;
  };
  return {
    db: { select },
    pgClient: {},
    startPoolMetrics: () => {},
    stopPoolMetrics: () => {},
  };
});

const svc = vi.hoisted(() => ({
  getApiStats: vi.fn(),
  listRecentCalls: vi.fn(),
  getApiTimeSeries: vi.fn(),
  listPayerCalls: vi.fn(),
  writeCallsCsv: vi.fn(),
}));

vi.mock("../services/apiService.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/apiService.js")>();
  return {
    ...actual,
    getApiStats: svc.getApiStats,
    listRecentCalls: svc.listRecentCalls,
    getApiTimeSeries: svc.getApiTimeSeries,
    listPayerCalls: svc.listPayerCalls,
  };
});

vi.mock("../services/apiCallsExport.js", () => ({ writeCallsCsv: svc.writeCallsCsv }));

import router from "./apis.js";
import { hashApiKey } from "../utils/crypto.js";
import { buildWalletAuthMessage } from "../lib/walletSignature.js";

const OWNER_KEY = "owner-api-key";
const OTHER_KEY = "other-api-key";
const owner = { id: "pub-owner", apiKeyHash: hashApiKey(OWNER_KEY) };
const other = { id: "pub-other", apiKeyHash: hashApiKey(OTHER_KEY) };
const ownedApi = { id: "api-1", publisherId: owner.id, archivedAt: null };

const OWNER_ROUTES = [
  "/apis/api-1/stats",
  "/apis/api-1/stats/time-series",
  "/apis/api-1/calls.csv",
];

function app() {
  const a = express();
  a.use(router);
  return a;
}

function signWallet(signer: Keypair, wallet: string, path: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const message = buildWalletAuthMessage({ method: "GET", path, walletAddress: wallet, timestamp });
  return { timestamp, signature: signer.sign(Buffer.from(message, "utf8")).toString("base64") };
}

beforeEach(() => {
  h.results = [];
  vi.clearAllMocks();
  svc.getApiStats.mockResolvedValue({ calls: 2, revenueUsdc: "0.02" });
  svc.listRecentCalls.mockResolvedValue([{ id: "call-1", payer: "GPAYER" }]);
  svc.getApiTimeSeries.mockResolvedValue([{ day: "2026-12-01", calls: 2, revenueUsdc: "0.02" }]);
  svc.listPayerCalls.mockResolvedValue({ calls: [{ id: "call-1" }], hasMore: false });
  svc.writeCallsCsv.mockImplementation(async (res: express.Response) => {
    res.write("id,payer\ncall-1,GPAYER\n");
  });
});

function expectNoReads() {
  expect(svc.getApiStats).not.toHaveBeenCalled();
  expect(svc.listRecentCalls).not.toHaveBeenCalled();
  expect(svc.getApiTimeSeries).not.toHaveBeenCalled();
  expect(svc.writeCallsCsv).not.toHaveBeenCalled();
  expect(svc.listPayerCalls).not.toHaveBeenCalled();
}

describe("provider stats and call history (apiKey + ownership)", () => {
  it.each(OWNER_ROUTES)("GET %s returns 401 without an API key", async (path) => {
    const res = await request(app()).get(path);
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it.each(OWNER_ROUTES)("GET %s returns 401 for an unknown API key", async (path) => {
    h.results = [[]];
    const res = await request(app()).get(path).set("x-api-key", "not-a-real-key");
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it.each(OWNER_ROUTES)("GET %s returns 404 to another publisher", async (path) => {
    h.results = [[other], [ownedApi]];
    const res = await request(app()).get(path).set("x-api-key", OTHER_KEY);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain("call-1");
    expectNoReads();
  });

  it("GET /apis/:id/stats returns totals and call history to the owner", async () => {
    h.results = [[owner], [ownedApi]];
    const res = await request(app()).get("/apis/api-1/stats").set("x-api-key", OWNER_KEY);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      apiId: "api-1",
      calls: 2,
      recentCalls: [{ id: "call-1", payer: "GPAYER" }],
    });
    expect(svc.getApiStats).toHaveBeenCalledWith("api-1", expect.anything());
  });

  it("GET /apis/:id/stats/time-series returns the series to the owner", async () => {
    h.results = [[owner], [ownedApi]];
    const res = await request(app())
      .get("/apis/api-1/stats/time-series?days=7")
      .set("x-api-key", OWNER_KEY);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ apiId: "api-1", days: 7 });
    expect(svc.getApiTimeSeries).toHaveBeenCalledWith("api-1", 7);
  });

  it("GET /apis/:id/calls.csv streams the export to the owner", async () => {
    h.results = [[owner], [ownedApi]];
    const res = await request(app()).get("/apis/api-1/calls.csv").set("x-api-key", OWNER_KEY);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text).toContain("call-1");
  });
});

describe("payer call history (wallet signature)", () => {
  const wallet = Keypair.random();
  const PATH = `/payers/${wallet.publicKey()}/calls`;

  it("returns 401 without signature headers", async () => {
    const res = await request(app()).get(PATH);
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it("returns 401 when another wallet signs the request", async () => {
    const sig = signWallet(Keypair.random(), wallet.publicKey(), PATH);
    const res = await request(app())
      .get(PATH)
      .set("X-Wallet-Timestamp", sig.timestamp)
      .set("X-Wallet-Signature", sig.signature);
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it("returns 401 when a signature for one wallet is replayed against another", async () => {
    const victim = Keypair.random();
    const sig = signWallet(wallet, wallet.publicKey(), PATH);
    const res = await request(app())
      .get(`/payers/${victim.publicKey()}/calls`)
      .set("X-Wallet-Timestamp", sig.timestamp)
      .set("X-Wallet-Signature", sig.signature);
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it("returns 401 for an expired signature", async () => {
    const timestamp = String(Math.floor(Date.now() / 1000) - 3_600);
    const message = buildWalletAuthMessage({
      method: "GET",
      path: PATH,
      walletAddress: wallet.publicKey(),
      timestamp,
    });
    const res = await request(app())
      .get(PATH)
      .set("X-Wallet-Timestamp", timestamp)
      .set("X-Wallet-Signature", wallet.sign(Buffer.from(message, "utf8")).toString("base64"));
    expect(res.status).toBe(401);
    expectNoReads();
  });

  it("returns 400 for an address that is not a Stellar public key", async () => {
    const res = await request(app()).get("/payers/not-a-wallet/calls");
    expect(res.status).toBe(400);
    expectNoReads();
  });

  it("returns the payer's own receipts when signed by that wallet", async () => {
    const sig = signWallet(wallet, wallet.publicKey(), PATH);
    const res = await request(app())
      .get(PATH)
      .set("X-Wallet-Timestamp", sig.timestamp)
      .set("X-Wallet-Signature", sig.signature);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ payer: wallet.publicKey(), calls: [{ id: "call-1" }] });
    expect(svc.listPayerCalls).toHaveBeenCalledWith(wallet.publicKey(), expect.anything());
  });
});
