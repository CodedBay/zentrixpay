import type { Response } from "express";
import { describe, expect, it } from "vitest";
import { settlementFrom } from "./settlement.js";

function resWithHeader(header: string | undefined): Response {
  return {
    getHeader: (name: string) => (name === "payment-response" ? header : undefined),
  } as unknown as Response;
}

describe("settlementFrom (single home, #460)", () => {
  const payload = Buffer.from(
    JSON.stringify({ payer: "GPAYER", transaction: "txhash", network: "stellar:testnet" }),
    "utf8",
  ).toString("base64");

  it("reads payer, transaction and network from the payment-response header", () => {
    expect(settlementFrom(resWithHeader(payload))).toEqual({
      payer: "GPAYER",
      transaction: "txhash",
      network: "stellar:testnet",
    });
  });

  it("returns an empty settlement when no header is present", () => {
    expect(settlementFrom(resWithHeader(undefined))).toEqual({});
  });

  it("returns an empty settlement for a header that is not base64 JSON", () => {
    expect(settlementFrom(resWithHeader("not-base64-json"))).toEqual({});
  });

  it("keeps only string fields from the decoded payload", () => {
    const odd = Buffer.from(
      JSON.stringify({ payer: 7, transaction: "tx", network: null }),
    ).toString("base64");
    expect(settlementFrom(resWithHeader(odd))).toEqual({ transaction: "tx" });
  });
});
