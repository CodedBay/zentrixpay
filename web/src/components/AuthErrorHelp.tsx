import React from "react";
import { STATS_AUTH_DOCS_URL } from "../api/authErrors.js";

/**
 * Shown under a 401/403 error from an owner-only or wallet-signed read (#330):
 * links to the doc that explains which credential each endpoint needs.
 */
export function AuthErrorHelp({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs text-gray-600 dark:text-gray-400 ${className}`}>
      <a
        href={STATS_AUTH_DOCS_URL}
        target="_blank"
        rel="noreferrer"
        className="text-indigo-600 underline hover:text-indigo-700 dark:text-indigo-400"
      >
        How access to stats and call history works
      </a>
    </p>
  );
}
