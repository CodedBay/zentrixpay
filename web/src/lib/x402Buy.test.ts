import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFreighterSigner,
  expectedNetworkPassphrase,
  expectedX402Network,
  PurchaseError,
  purchaseResource,
} from "./x402Buy.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";
const MOCK_ADDRESS = `G${"A".repeat(55)}`;

function mockFetch(response: Partial<Response> & { ok: boolean }) {
  return vi.fn().mockResolvedValue(response);
}

// ---------------------------------------------------------------------------
// createFreighterSigner
// ---------------------------------------------------------------------------

describe("createFreighterSigner", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns a signer whose address matches the supplied address", () => {
    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    expect(signer.address).toBe(MOCK_ADDRESS);
  });

  it("signAuthEntry delegates to @stellar/freighter-api and returns the signed entry", async () => {
    const signAuthEntry = vi.fn().mockResolvedValue({
      signedAuthEntry: "signedEntry123",
      signerAddress: MOCK_ADDRESS,
      error: null,
    });
    vi.mock("@stellar/freighter-api", () => ({ signAuthEntry, signTransaction: vi.fn() }));

    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    const result = await signer.signAuthEntry("rawEntry");
    expect(result).toEqual({ signedAuthEntry: "signedEntry123", signerAddress: MOCK_ADDRESS });
  });

  it("signAuthEntry throws when Freighter reports an error", async () => {
    vi.mock("@stellar/freighter-api", () => ({
      signAuthEntry: vi
        .fn()
        .mockResolvedValue({ error: { message: "User rejected" }, signedAuthEntry: null }),
      signTransaction: vi.fn(),
    }));

    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    await expect(signer.signAuthEntry("rawEntry")).rejects.toThrow("User rejected");
  });

  it("signAuthEntry throws when signedAuthEntry is null and no error message", async () => {
    vi.mock("@stellar/freighter-api", () => ({
      signAuthEntry: vi.fn().mockResolvedValue({ error: null, signedAuthEntry: null }),
      signTransaction: vi.fn(),
    }));

    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    await expect(signer.signAuthEntry("rawEntry")).rejects.toThrow(
      "Freighter returned no signed authorization entry.",
    );
  });

  it("signTransaction delegates to @stellar/freighter-api and returns the signed XDR", async () => {
    vi.mock("@stellar/freighter-api", () => ({
      signAuthEntry: vi.fn(),
      signTransaction: vi.fn().mockResolvedValue({
        signedTxXdr: "xdr==",
        signerAddress: MOCK_ADDRESS,
        error: null,
      }),
    }));

    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    const result = await signer.signTransaction("rawXdr");
    expect(result).toEqual({ signedTxXdr: "xdr==", signerAddress: MOCK_ADDRESS });
  });

  it("signTransaction throws when Freighter reports an error", async () => {
    vi.mock("@stellar/freighter-api", () => ({
      signAuthEntry: vi.fn(),
      signTransaction: vi.fn().mockResolvedValue({
        error: { message: "Wallet locked" },
        signedTxXdr: "",
      }),
    }));

    const signer = createFreighterSigner(MOCK_ADDRESS, TESTNET_PASSPHRASE);
    await expect(signer.signTransaction("rawXdr")).rejects.toThrow("Wallet locked");
  });
});

// ---------------------------------------------------------------------------
// expectedNetworkPassphrase / expectedX402Network
// ---------------------------------------------------------------------------

describe("expectedNetworkPassphrase", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns testnet passphrase by default", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "testnet");
    expect(expectedNetworkPassphrase()).toBe(TESTNET_PASSPHRASE);
  });

  it("returns mainnet passphrase when VITE_STELLAR_NETWORK is 'mainnet'", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "mainnet");
    expect(expectedNetworkPassphrase()).toBe(MAINNET_PASSPHRASE);
  });
});

describe("expectedX402Network", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns 'stellar-testnet' by default", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "testnet");
    expect(expectedX402Network()).toContain("testnet");
  });

  it("returns a mainnet network identifier for 'mainnet'", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "mainnet");
    const net = expectedX402Network();
    expect(net).not.toContain("testnet");
  });
});

// ---------------------------------------------------------------------------
// purchaseResource
// ---------------------------------------------------------------------------

describe("purchaseResource", () => {
  afterEach(() => vi.unstubAllGlobals());

  // Mocking @x402/fetch and createFreighterX402Client is heavy: test the
  // success/error paths via stubbed global fetch, treating wrapFetchWithPayment
  // as a passthrough in unit-test mode.

  it("returns url and receipt for a JSON link resource", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetch({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({
          url: "https://example.com/file.pdf",
          receipt: { paymentId: "pay_1", amount: "1.00", currency: "USDC" },
        }),
        blob: async () => new Blob(),
        text: async () => "",
      }),
    );

    // purchaseResource internally calls createFreighterX402Client which needs
    // Freighter. For a unit test we bypass the payment layer by stubbing
    // wrapFetchWithPayment to return the global fetch directly.
    vi.mock("@x402/fetch", async (importOriginal) => {
      const original = await importOriginal<typeof import("@x402/fetch")>();
      return {
        ...original,
        wrapFetchWithPayment: (_fetch: typeof fetch) => _fetch,
      };
    });

    const result = await purchaseResource("https://api.test/resources/r1", MOCK_ADDRESS);
    expect(result.url).toBe("https://example.com/file.pdf");
    expect(result.receipt).toMatchObject({ paymentId: "pay_1", currency: "USDC" });
  });

  it("throws PurchaseError with status when the server returns a non-ok response", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetch({
        ok: false,
        status: 402,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ error: "Payment required" }),
        blob: async () => new Blob(),
        text: async () => "",
      }),
    );

    vi.mock("@x402/fetch", async (importOriginal) => {
      const original = await importOriginal<typeof import("@x402/fetch")>();
      return {
        ...original,
        wrapFetchWithPayment: (_fetch: typeof fetch) => _fetch,
      };
    });

    const err = await purchaseResource("https://api.test/resources/r1", MOCK_ADDRESS).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(PurchaseError);
    expect((err as PurchaseError).status).toBe(402);
  });

  it("throws PurchaseError when wrapFetchWithPayment throws (signing failure)", async () => {
    vi.mock("@x402/fetch", async (importOriginal) => {
      const original = await importOriginal<typeof import("@x402/fetch")>();
      return {
        ...original,
        wrapFetchWithPayment: () => async () => {
          throw new Error("Wallet rejected the signature");
        },
      };
    });

    const err = await purchaseResource("https://api.test/resources/r1", MOCK_ADDRESS).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(PurchaseError);
    expect(err.message).toContain("Wallet rejected the signature");
  });

  it("returns a download object for a non-JSON (file) resource", async () => {
    const blob = new Blob(["binary"], { type: "application/octet-stream" });
    vi.stubGlobal(
      "fetch",
      mockFetch({
        ok: true,
        status: 200,
        headers: new Headers({
          "content-type": "application/octet-stream",
          "content-disposition": 'attachment; filename="report.pdf"',
        }),
        json: async () => ({}),
        blob: async () => blob,
        text: async () => "",
      }),
    );

    // URL.createObjectURL is not available in jsdom; stub it.
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn().mockReturnValue("blob:fake") });

    vi.mock("@x402/fetch", async (importOriginal) => {
      const original = await importOriginal<typeof import("@x402/fetch")>();
      return {
        ...original,
        wrapFetchWithPayment: (_fetch: typeof fetch) => _fetch,
      };
    });

    const result = await purchaseResource("https://api.test/resources/r2", MOCK_ADDRESS);
    expect(result.download).toBeDefined();
    expect(result.download?.filename).toBe("report.pdf");
  });

  it("includes txHash and explorerUrl when x-payment-response header is present", async () => {
    const txHash = "abc123deadbeef";
    vi.stubGlobal(
      "fetch",
      mockFetch({
        ok: true,
        status: 200,
        headers: new Headers({
          "content-type": "application/json",
          "x-payment-response": btoa(JSON.stringify({ transaction: txHash })),
        }),
        json: async () => ({ url: "https://example.com" }),
        blob: async () => new Blob(),
        text: async () => "",
      }),
    );

    vi.mock("@x402/fetch", async (importOriginal) => {
      const original = await importOriginal<typeof import("@x402/fetch")>();
      return {
        ...original,
        wrapFetchWithPayment: (_fetch: typeof fetch) => _fetch,
        decodePaymentResponseHeader: (_h: string) => ({ transaction: txHash }),
      };
    });

    const result = await purchaseResource("https://api.test/resources/r3", MOCK_ADDRESS);
    expect(result.txHash).toBe(txHash);
    expect(result.explorerUrl).toContain(txHash);
  });
});

// ---------------------------------------------------------------------------
// PurchaseError
// ---------------------------------------------------------------------------

describe("PurchaseError", () => {
  it("carries the HTTP status and reports name as PurchaseError", () => {
    const err = new PurchaseError("bad payment", 402);
    expect(err.status).toBe(402);
    expect(err.name).toBe("PurchaseError");
    expect(err.message).toBe("bad payment");
    expect(err).toBeInstanceOf(Error);
  });

  it("allows undefined status", () => {
    const err = new PurchaseError("network failure");
    expect(err.status).toBeUndefined();
  });
});
