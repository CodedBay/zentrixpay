/**
 * 401/403 handling for owner-only and wallet-signed reads (#330).
 *
 * Provider stats and call history need the owning publisher's x-api-key; payer
 * call history and entitlements need a fresh signature from that wallet. The
 * server answers 401 when the credential is missing or invalid and 403 when it
 * is valid but not allowed. These errors carry the status and a hint so the UI
 * can tell the user what to do instead of showing a bare "HTTP 401".
 *
 * See docs/stats-and-history-auth.md.
 */

export const STATS_AUTH_DOCS_URL =
  "https://github.com/anitajordan22244-afk/zentrixpay/blob/main/docs/stats-and-history-auth.md";

export type AuthScheme = "apiKey" | "walletSignature";

export class ApiAuthError extends Error {
  readonly status: 401 | 403;
  readonly scheme: AuthScheme;
  /** The server's own error text, when it sent one. */
  readonly serverMessage: string | null;
  readonly docsUrl = STATS_AUTH_DOCS_URL;

  constructor(status: 401 | 403, scheme: AuthScheme, serverMessage: string | null) {
    super(authErrorMessage(status, scheme, serverMessage));
    this.name = "ApiAuthError";
    this.status = status;
    this.scheme = scheme;
    this.serverMessage = serverMessage;
  }
}

export function isAuthStatus(status: number): status is 401 | 403 {
  return status === 401 || status === 403;
}

export function isApiAuthError(err: unknown): err is ApiAuthError {
  return err instanceof ApiAuthError;
}

function authErrorMessage(
  status: 401 | 403,
  scheme: AuthScheme,
  serverMessage: string | null,
): string {
  const detail = serverMessage ? ` (${serverMessage})` : "";
  let hint: string;
  if (scheme === "apiKey") {
    hint =
      status === 401
        ? "Your provider API key is missing or no longer valid. Sign in again with the key " +
          "you received at registration, or rotate it from a working session."
        : "This API key is not allowed to read this data. Only the publisher that owns the API " +
          "can see its stats and call history.";
  } else {
    hint =
      status === 401
        ? "The wallet signature was missing, expired or did not match. Reconnect the wallet " +
          "that owns this history, check your device clock, and approve the signing request."
        : "This wallet is not allowed to read this data. Call history is private to the " +
          "payer wallet.";
  }
  return `${hint}${detail}`;
}
