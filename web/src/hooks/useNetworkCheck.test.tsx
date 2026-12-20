import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getNetworkDetails } = vi.hoisted(() => ({ getNetworkDetails: vi.fn() }));

vi.mock("@stellar/freighter-api", () => ({ getNetworkDetails }));

import { checkNetwork, confirmMainnetSession, resetMainnetConfirmation } from "./useNetworkCheck";

const TESTNET = "Test SDF Network ; September 2015";
const MAINNET = "Public Global Stellar Network ; September 2015";
const MAINNET_CONFIRM_KEY = "zentrixpay_mainnet_confirmed";

// jsdom in this config may leave sessionStorage undefined; give each test a fresh store.
function installSessionStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage);
  return store;
}

let store: Map<string, string>;

beforeEach(() => {
  getNetworkDetails.mockReset();
  store = installSessionStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkNetwork", () => {
  describe("connected on the expected network", () => {
    it("returns null when the wallet is on testnet and testnet is expected", async () => {
      getNetworkDetails.mockResolvedValue({ network: "TESTNET", networkPassphrase: TESTNET });
      await expect(checkNetwork(TESTNET)).resolves.toBeNull();
    });

    it("reads the passphrase from a nested result payload", async () => {
      getNetworkDetails.mockResolvedValue({ result: { networkPassphrase: TESTNET } });
      await expect(checkNetwork(TESTNET)).resolves.toBeNull();
    });
  });

  describe("network mismatch", () => {
    it("asks to switch to testnet when the wallet is on mainnet", async () => {
      getNetworkDetails.mockResolvedValue({ networkPassphrase: MAINNET });
      const warning = await checkNetwork(TESTNET);
      expect(warning).toMatch(/Network mismatch/);
      expect(warning).toContain("Stellar Testnet");
    });

    it("asks to switch to mainnet when the wallet is on testnet", async () => {
      getNetworkDetails.mockResolvedValue({ networkPassphrase: TESTNET });
      const warning = await checkNetwork(MAINNET);
      expect(warning).toMatch(/Network mismatch/);
      expect(warning).toContain("Stellar Mainnet");
    });

    it("names an unknown expected network by its passphrase", async () => {
      const custom = "Standalone Network ; February 2017";
      getNetworkDetails.mockResolvedValue({ networkPassphrase: TESTNET });
      await expect(checkNetwork(custom)).resolves.toContain(custom);
    });
  });

  describe("disconnected or unreadable wallet", () => {
    it("returns null when Freighter reports an error (signing will surface it)", async () => {
      getNetworkDetails.mockResolvedValue({ error: "User declined access" });
      await expect(checkNetwork(TESTNET)).resolves.toBeNull();
    });

    it("returns null when no passphrase is available", async () => {
      getNetworkDetails.mockResolvedValue({});
      await expect(checkNetwork(TESTNET)).resolves.toBeNull();
    });
  });

  describe("mainnet confirmation", () => {
    it("asks for confirmation on mainnet until the session is confirmed", async () => {
      getNetworkDetails.mockResolvedValue({ networkPassphrase: MAINNET });
      await expect(checkNetwork(MAINNET)).resolves.toMatch(/explicit confirmation/);

      confirmMainnetSession();
      expect(store.get(MAINNET_CONFIRM_KEY)).toBe("true");
      await expect(checkNetwork(MAINNET)).resolves.toBeNull();
    });

    it("asks again after the confirmation is reset", async () => {
      getNetworkDetails.mockResolvedValue({ networkPassphrase: MAINNET });
      confirmMainnetSession();
      resetMainnetConfirmation();
      expect(store.has(MAINNET_CONFIRM_KEY)).toBe(false);
      await expect(checkNetwork(MAINNET)).resolves.toMatch(/explicit confirmation/);
    });

    it("never asks for mainnet confirmation on testnet", async () => {
      getNetworkDetails.mockResolvedValue({ networkPassphrase: TESTNET });
      await expect(checkNetwork(TESTNET)).resolves.toBeNull();
    });
  });

  describe("storage failures", () => {
    it("confirm and reset do not throw when sessionStorage is unavailable", () => {
      vi.stubGlobal("sessionStorage", {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("denied");
        },
        removeItem: () => {
          throw new Error("denied");
        },
      });
      expect(() => confirmMainnetSession()).not.toThrow();
      expect(() => resetMainnetConfirmation()).not.toThrow();
    });
  });
});
