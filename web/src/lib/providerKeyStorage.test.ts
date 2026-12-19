import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  clearProviderKey,
  isProviderKeyRemembered,
  PROVIDER_KEY_STORAGE,
  readProviderKey,
  saveProviderKey,
} from "./providerKeyStorage.js";

// Use a simple in-memory store to simulate sessionStorage / localStorage.
function makeStore(): Storage {
  const data: Record<string, string> = {};
  return {
    get length() {
      return Object.keys(data).length;
    },
    key: (i: number) => Object.keys(data)[i] ?? null,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
    removeItem: (k: string) => {
      delete data[k];
    },
    clear: () => {
      for (const k of Object.keys(data)) delete data[k];
    },
  };
}

let sessionStore: Storage;
let localStore: Storage;

beforeEach(() => {
  sessionStore = makeStore();
  localStore = makeStore();

  vi.stubGlobal("sessionStorage", sessionStore);
  vi.stubGlobal("localStorage", localStore);
});

// ── readProviderKey ───────────────────────────────────────────────────────────

describe("readProviderKey", () => {
  it("returns empty string when both stores are empty", () => {
    expect(readProviderKey()).toBe("");
  });

  it("returns the session key when only sessionStorage has it", () => {
    sessionStore.setItem(PROVIDER_KEY_STORAGE, "sess-key");
    expect(readProviderKey()).toBe("sess-key");
  });

  it("returns the local key when only localStorage has it", () => {
    localStore.setItem(PROVIDER_KEY_STORAGE, "local-key");
    expect(readProviderKey()).toBe("local-key");
  });

  it("prefers sessionStorage over localStorage when both have a value", () => {
    sessionStore.setItem(PROVIDER_KEY_STORAGE, "sess-key");
    localStore.setItem(PROVIDER_KEY_STORAGE, "local-key");
    expect(readProviderKey()).toBe("sess-key");
  });

  it("returns empty string when storage throws", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("unavailable");
      },
    });
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("unavailable");
      },
    });
    expect(readProviderKey()).toBe("");
  });
});

// ── isProviderKeyRemembered ───────────────────────────────────────────────────

describe("isProviderKeyRemembered", () => {
  it("returns false when localStorage is empty", () => {
    expect(isProviderKeyRemembered()).toBe(false);
  });

  it("returns true when localStorage has the key", () => {
    localStore.setItem(PROVIDER_KEY_STORAGE, "some-key");
    expect(isProviderKeyRemembered()).toBe(true);
  });

  it("returns false when only sessionStorage has the key", () => {
    sessionStore.setItem(PROVIDER_KEY_STORAGE, "sess-only");
    expect(isProviderKeyRemembered()).toBe(false);
  });

  it("returns false when storage throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("unavailable");
      },
    });
    expect(isProviderKeyRemembered()).toBe(false);
  });
});

// ── saveProviderKey ───────────────────────────────────────────────────────────

describe("saveProviderKey", () => {
  it("writes to sessionStorage when remember is false", () => {
    saveProviderKey("my-key", false);
    expect(sessionStore.getItem(PROVIDER_KEY_STORAGE)).toBe("my-key");
    expect(localStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
  });

  it("writes to both stores when remember is true", () => {
    saveProviderKey("my-key", true);
    expect(sessionStore.getItem(PROVIDER_KEY_STORAGE)).toBe("my-key");
    expect(localStore.getItem(PROVIDER_KEY_STORAGE)).toBe("my-key");
  });

  it("removes any previously remembered key when remember switches to false", () => {
    localStore.setItem(PROVIDER_KEY_STORAGE, "old-key");
    saveProviderKey("new-key", false);
    expect(localStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
    expect(sessionStore.getItem(PROVIDER_KEY_STORAGE)).toBe("new-key");
  });

  it("stores an empty string as the key value (clears effectively but does not throw)", () => {
    expect(() => saveProviderKey("", false)).not.toThrow();
  });
});

// ── clearProviderKey ──────────────────────────────────────────────────────────

describe("clearProviderKey", () => {
  it("removes the key from both stores", () => {
    sessionStore.setItem(PROVIDER_KEY_STORAGE, "sess-key");
    localStore.setItem(PROVIDER_KEY_STORAGE, "local-key");
    clearProviderKey();
    expect(sessionStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
    expect(localStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
  });

  it("is a no-op when neither store has the key", () => {
    expect(() => clearProviderKey()).not.toThrow();
  });

  it("clears only sessionStorage when only it has the key", () => {
    sessionStore.setItem(PROVIDER_KEY_STORAGE, "sess-key");
    clearProviderKey();
    expect(sessionStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
  });

  it("clears only localStorage when only it has the key", () => {
    localStore.setItem(PROVIDER_KEY_STORAGE, "local-key");
    clearProviderKey();
    expect(localStore.getItem(PROVIDER_KEY_STORAGE)).toBeNull();
  });
});

// ── migration / round-trip behaviour ─────────────────────────────────────────

describe("round-trip", () => {
  it("key saved with remember=true survives a clearProviderKey and reads empty afterwards", () => {
    saveProviderKey("key-123", true);
    expect(readProviderKey()).toBe("key-123");
    clearProviderKey();
    expect(readProviderKey()).toBe("");
    expect(isProviderKeyRemembered()).toBe(false);
  });

  it("switching from remember=true to remember=false removes localStorage copy", () => {
    saveProviderKey("key-abc", true);
    expect(isProviderKeyRemembered()).toBe(true);
    // User unchecks "remember" and re-saves
    saveProviderKey("key-abc", false);
    expect(isProviderKeyRemembered()).toBe(false);
    expect(readProviderKey()).toBe("key-abc"); // still readable from session
  });
});
