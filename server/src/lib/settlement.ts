import type { Response } from "express";

// Single home (#320/#460) for reading the settlement the x402 middleware
// reported on a proxied response. routes/apis.ts imports this instead of
// keeping a parallel copy.

/** Settlement details the x402 middleware reported for a charged call, if any. */
export interface SettlementInfo {
  payer?: string;
  transaction?: string;
  network?: string;
}

/** The settlement the x402 middleware reported on the response, if any. */
export function settlementFrom(res: Response): SettlementInfo {
  const header = res.getHeader("payment-response") ?? res.getHeader("x-payment-response");
  if (typeof header !== "string") return {};
  try {
    const decoded = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    return {
      payer: typeof decoded?.payer === "string" ? decoded.payer : undefined,
      transaction:
        typeof decoded?.transaction === "string" && decoded.transaction
          ? decoded.transaction
          : undefined,
      network:
        typeof decoded?.network === "string" && decoded.network ? decoded.network : undefined,
    };
  } catch {
    return {};
  }
}
