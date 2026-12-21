import { config } from "../config.js";
import type { ApiRow } from "../db/schema.js";

// Single home (#320/#460) for the proxy's secret handling on the wire: the
// query-parameter injection on the way out, and header rewriting on the way
// back. routes/apis.ts imports these instead of keeping parallel copies.

/** Secrets injected into an upstream request: header and/or query parameter. */
export interface UpstreamSecrets {
  queryName?: string;
  values: string[];
}

function decodeQueryPart(part: string): string {
  try {
    return decodeURIComponent(part.replace(/\+/g, " "));
  } catch {
    return part;
  }
}

/**
 * Set the provider's secret query parameter on the upstream URL. Any value the
 * caller sent under the same name is dropped so it cannot override the
 * provider's key. The rest of the query string is left byte-for-byte as sent.
 */
export function withSecretQueryParam(target: URL, name: string, value: string): URL {
  const kept = target.search
    .slice(1)
    .split("&")
    .filter((pair) => pair && decodeQueryPart(pair.split("=")[0]) !== name);
  kept.push(`${encodeURIComponent(name)}=${encodeURIComponent(value)}`);
  target.search = kept.join("&");
  return target;
}

/** Remove a secret query parameter (by name or by value) from a URL-ish string. */
export function stripSecretParam(value: string, secrets: UpstreamSecrets): string {
  const queryStart = value.indexOf("?");
  if (queryStart === -1) return value;
  const hashStart = value.indexOf("#", queryStart);
  const query = value.slice(queryStart + 1, hashStart === -1 ? undefined : hashStart);
  const kept = query.split("&").filter((pair) => {
    if (!pair) return false;
    const [rawKey, ...rest] = pair.split("=");
    const key = decodeQueryPart(rawKey);
    return key !== secrets.queryName && !secrets.values.includes(decodeQueryPart(rest.join("=")));
  });
  return (
    value.slice(0, queryStart) +
    (kept.length ? `?${kept.join("&")}` : "") +
    (hashStart === -1 ? "" : value.slice(hashStart))
  );
}

/** Replace any literal (or URL-encoded) occurrence of a secret value. */
function redactSecrets(value: string, secrets: UpstreamSecrets): string {
  let out = value;
  for (const secret of secrets.values) {
    if (secret.length < 4) continue;
    for (const form of new Set([secret, encodeURIComponent(secret)])) {
      out = out.split(form).join("[redacted]");
    }
  }
  return out;
}

// Response headers that carry URLs; secret query parameters are removed from these.
const URL_HEADERS = new Set(["location", "content-location", "link", "refresh"]);

/**
 * Rewrite or suppress a redirect target pointing to the configured upstream origin (#318).
 * - If the redirect points to the configured upstream origin and falls within the
 *   API's configured base path, it is rewritten to the gateway proxy:
 *   `${config.BASE_URL}/api/${api.id}${subpath}`
 * - If the redirect points to the configured upstream origin but falls outside the
 *   API's configured base path, it is suppressed (returns null) so responses do not
 *   disclose private upstream origin details to callers.
 * - If the redirect points to an unrelated external destination, it is preserved as-is.
 */
export function rewriteOrSuppressRedirect(
  location: string,
  api: Pick<ApiRow, "id" | "upstreamUrl">,
): string | null {
  let base: URL;
  try {
    base = new URL(api.upstreamUrl);
  } catch {
    return null;
  }

  // Base directory with trailing slash for resolving relative subpaths accurately
  const baseDir = new URL(
    base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`,
    base.origin,
  );

  let target: URL;
  try {
    target = new URL(location, baseDir);
  } catch {
    return null;
  }

  const isUpstreamOrigin = target.origin.toLowerCase() === base.origin.toLowerCase();

  if (isUpstreamOrigin) {
    const basePath = base.pathname.replace(/\/+$/, "");
    const targetPath = target.pathname.replace(/\/+$/, "");

    const isWithinBoundary =
      !basePath ||
      basePath === "/" ||
      targetPath === basePath ||
      target.pathname.startsWith(`${basePath}/`);

    if (isWithinBoundary) {
      const subpath =
        basePath && basePath !== "/" ? target.pathname.slice(basePath.length) : target.pathname;
      const cleanSubpath = subpath ? (subpath.startsWith("/") ? subpath : `/${subpath}`) : "";
      return `${config.BASE_URL}/api/${api.id}${cleanSubpath}${target.search}${target.hash}`;
    }

    // Redirect points to the upstream origin but outside its base path:
    // Suppress it to prevent disclosing private upstream origin details.
    return null;
  }

  // Preserves redirects to unrelated external destinations according to policy
  return location;
}

/**
 * Prepare an upstream response header for the caller: rewrite or suppress upstream URLs,
 * preserve external destinations, and make sure no provider secret is echoed back.
 */
export function rewriteResponseHeader(
  name: string,
  value: string,
  api: ApiRow,
  secrets: UpstreamSecrets,
): string | null {
  const lowerName = name.toLowerCase();
  let out = value;

  if (lowerName === "location" || lowerName === "content-location") {
    const rewritten = rewriteOrSuppressRedirect(out, api);
    if (!rewritten) return null;
    out = rewritten;
  }

  if (URL_HEADERS.has(lowerName)) {
    out = stripSecretParam(out, secrets);
  }

  return redactSecrets(out, secrets);
}
