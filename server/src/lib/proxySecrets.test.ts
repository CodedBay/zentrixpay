import { describe, expect, it, vi } from "vitest";

vi.mock("../config.js", () => ({ config: { BASE_URL: "https://gateway.test" } }));

import type { ApiRow } from "../db/schema.js";
import {
  rewriteOrSuppressRedirect,
  rewriteResponseHeader,
  stripSecretParam,
  withSecretQueryParam,
} from "./proxySecrets.js";

const API = {
  id: "ap_cuid_1",
  upstreamUrl: "https://up.test/v1",
} as Pick<ApiRow, "id" | "upstreamUrl">;

const fullApi = API as ApiRow;

describe("withSecretQueryParam (single home, #460)", () => {
  it("replaces a caller-supplied value under the same name and keeps the rest", () => {
    const target = new URL("https://up.test/v1/items?a=1&api_key=caller&b=2");
    const out = withSecretQueryParam(target, "api_key", "provider-secret");
    expect(out).toBe(target);
    expect(out.search).toBe("?a=1&b=2&api_key=provider-secret");
  });

  it("appends the parameter when the caller sent none", () => {
    const target = new URL("https://up.test/v1/items?a=1");
    expect(withSecretQueryParam(target, "key", "s3cret").search).toBe("?a=1&key=s3cret");
  });
});

describe("stripSecretParam (single home, #460)", () => {
  it("drops the secret parameter by name and by value, keeping unrelated pairs", () => {
    expect(
      stripSecretParam("https://up.test/v1/items?tag=x&api_key=provider-secret", {
        queryName: "api_key",
        values: ["provider-secret"],
      }),
    ).toBe("https://up.test/v1/items?tag=x");
  });

  it("leaves strings without a query, and preserves the fragment", () => {
    expect(stripSecretParam("https://up.test/v1/items", { values: [] })).toBe(
      "https://up.test/v1/items",
    );
    expect(
      stripSecretParam("https://up.test/v1/items?api_key=provider-secret#frag", {
        queryName: "api_key",
        values: ["provider-secret"],
      }),
    ).toBe("https://up.test/v1/items#frag");
  });
});

describe("rewriteResponseHeader keeps the #318 redirect policy", () => {
  it("rewrites an in-bounds upstream redirect to the proxy and strips secrets", () => {
    expect(
      rewriteResponseHeader(
        "location",
        "https://up.test/v1/items/42?page=2&api_key=provider-secret",
        fullApi,
        { queryName: "api_key", values: ["provider-secret"] },
      ),
    ).toBe("https://gateway.test/api/ap_cuid_1/items/42?page=2");
  });

  it("suppresses an upstream redirect outside the configured base path", () => {
    expect(
      rewriteResponseHeader("location", "https://up.test/admin/secrets", fullApi, {
        values: [],
      }),
    ).toBeNull();
    expect(rewriteOrSuppressRedirect("https://up.test/v2/items", API)).toBeNull();
  });

  it("preserves redirects to unrelated external destinations", () => {
    expect(rewriteOrSuppressRedirect("https://auth.example/oauth", API)).toBe(
      "https://auth.example/oauth",
    );
  });

  it("redacts secret values echoed in any header", () => {
    expect(
      rewriteResponseHeader("x-debug", "built with provider-secret at noon", fullApi, {
        values: ["provider-secret"],
      }),
    ).toBe("built with [redacted] at noon");
  });
});
