import { afterEach, describe, expect, it, vi } from "vitest";
import { describeCallError, describeHeaderError } from "./callErrors.js";

function gatewayError(status: number, extra: { code?: string; reason?: string } = {}) {
  return Object.assign(new Error(`raw server message ${status}`), { status, ...extra });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("describeCallError", () => {
  it("explains a network failure without the raw fetch message", () => {
    const message = describeCallError(new TypeError("Failed to fetch"));
    expect(message).toMatch(/internet connection/);
    expect(message).not.toContain("Failed to fetch");
  });

  it("recognizes Firefox and Safari network errors", () => {
    expect(
      describeCallError(new TypeError("NetworkError when attempting to fetch resource.")),
    ).toMatch(/internet connection/);
    expect(describeCallError(new TypeError("Load failed"))).toMatch(/internet connection/);
  });

  it("explains timeouts and aborted requests", () => {
    expect(describeCallError(new DOMException("signal timed out", "TimeoutError"))).toMatch(
      /timed out/,
    );
    expect(describeCallError(new DOMException("aborted", "AbortError"))).toMatch(/timed out/);
  });

  it("explains a payment cancelled in the wallet", () => {
    expect(describeCallError(new Error("User declined access"))).toMatch(
      /cancelled in your wallet/,
    );
  });

  it("explains 402 payment failures", () => {
    expect(describeCallError(gatewayError(402, { code: "PAYMENT_REQUIRED" }))).toMatch(
      /payment could not be completed/,
    );
  });

  it("explains rate limiting", () => {
    expect(describeCallError(gatewayError(429))).toMatch(/Too many requests/);
  });

  it("explains upstream timeouts and outages", () => {
    expect(describeCallError(gatewayError(504, { reason: "timeout" }))).toMatch(/too long/);
    expect(describeCallError(gatewayError(502, { reason: "network" }))).toMatch(
      /couldn't reach this API's server/,
    );
    expect(describeCallError(gatewayError(502, { code: "upstream_failed" }))).toMatch(
      /temporarily unavailable/,
    );
  });

  it("includes the status for other gateway errors, never the raw message", () => {
    const message = describeCallError(gatewayError(400));
    expect(message).toContain("HTTP 400");
    expect(message).not.toContain("raw server message");
  });

  it("never shows a stack trace for unknown errors", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("boom");
    err.stack = "Error: boom\n    at sendRequest (TryItModal.tsx:134:5)";
    const message = describeCallError(err);
    expect(message).toMatch(/Something went wrong/);
    expect(message).not.toContain("at sendRequest");
    expect(message).not.toContain("boom");
  });

  it("handles non-Error values", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(describeCallError(undefined)).toMatch(/Something went wrong/);
    expect(describeCallError({ weird: true })).toMatch(/Something went wrong/);
  });
});

describe("describeHeaderError", () => {
  it("explains what makes a header valid", () => {
    expect(describeHeaderError()).toMatch(/header is invalid/);
  });
});
