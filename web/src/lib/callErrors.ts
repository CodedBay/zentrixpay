/**
 * Turn a failure from a paid call into a message a person can act on (#336).
 *
 * Errors from fetch, the wallet and the gateway arrive in many shapes. Raw
 * messages ("Failed to fetch", "TypeError: …", stack traces, JSON blobs) are
 * never shown; anything unrecognized gets a generic message and is logged to
 * the console for debugging.
 */

/** Shape of ProxyApiError and its subclasses from @zentrixpay/client. */
interface GatewayErrorLike {
  status: number;
  code?: string;
  reason?: string;
}

function isGatewayError(err: unknown): err is GatewayErrorLike {
  return (
    typeof err === "object" &&
    err !== null &&
    typeof (err as { status?: unknown }).status === "number"
  );
}

function errorName(err: unknown): string {
  return typeof err === "object" && err !== null && "name" in err ? String(err.name) : "";
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "";
}

const NETWORK_MESSAGE = "Couldn't reach the gateway. Check your internet connection and try again.";
const TIMEOUT_MESSAGE = "The request timed out. Please try again in a moment.";
const GENERIC_MESSAGE = "Something went wrong while sending the request. Please try again.";

function describeGatewayError(err: GatewayErrorLike): string {
  const code = (err.code ?? "").toLowerCase();
  const reason = (err.reason ?? "").toLowerCase();

  if (err.status === 402 || code === "payment_required") {
    return "The payment could not be completed. Make sure your wallet has enough USDC on the right network, then try again.";
  }
  if (err.status === 429 || code === "rate_limited") {
    return "Too many requests. Wait a moment and try again.";
  }
  if (reason === "timeout" || err.status === 504) {
    return "The API took too long to respond. Please try again later.";
  }
  if (reason === "network") {
    return "The gateway couldn't reach this API's server. The provider may be having problems; try again later.";
  }
  if (reason === "too_large") {
    return "The API's response was too large to return.";
  }
  if (reason === "blocked") {
    return "This API's server address is not allowed by the gateway.";
  }
  if (code === "upstream_failed" || err.status === 502 || err.status === 503) {
    return "The API is temporarily unavailable. Please try again later.";
  }
  if (err.status === 404) {
    return "This API could not be found. It may have been removed or unlisted.";
  }
  if (err.status === 401 || err.status === 403) {
    return "This request was refused. Your wallet may not be allowed to call this API.";
  }
  if (err.status >= 500) {
    return `The gateway had a problem handling the request (HTTP ${err.status}). Please try again later.`;
  }
  return `The request was rejected (HTTP ${err.status}). Check the method, path and body, then try again.`;
}

export function describeCallError(err: unknown): string {
  if (isGatewayError(err)) return describeGatewayError(err);

  const name = errorName(err);
  const message = errorMessage(err);

  if (name === "AbortError" || name === "TimeoutError" || /timed? ?out/i.test(message)) {
    return TIMEOUT_MESSAGE;
  }

  if (/declin|reject|denied|cancel/i.test(message)) {
    return "The payment was cancelled in your wallet, so nothing was charged.";
  }

  if (/insufficient|underfunded|balance/i.test(message)) {
    return "Your wallet doesn't have enough USDC (or XLM for fees) to pay for this call.";
  }

  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_network|econnrefused|enotfound/i.test(
      message,
    )
  ) {
    return NETWORK_MESSAGE;
  }

  console.error("Try it request failed", err);
  return GENERIC_MESSAGE;
}

/** Message for a header the browser refuses (e.g. a name with spaces). */
export function describeHeaderError(): string {
  return "A request header is invalid. Header names can only contain letters, digits and - _ . characters, and values can't contain line breaks.";
}
