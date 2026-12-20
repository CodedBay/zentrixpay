import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  HTTP_METHODS,
  createApi,
  downloadApiCallsCsv,
  downloadPayoutsCsv,
  fetchApiStats,
  fetchMyApis,
  fetchPayouts,
  type PayoutSummary,
  registerPublisher,
  updateApi,
  verifyApiOwnership,
  type ApiStats,
  type HttpMethod,
  type OwnerApi,
  PASS_DURATION_MAX_HOURS,
  PASS_DURATION_MIN_HOURS,
  formatPassDuration,
} from "../api/apis.js";
import { useAsync } from "../hooks/useAsync.js";
import type { WalletState } from "../hooks/useWalletConnection.js";
import { ErrorBanner } from "./ErrorBanner.js";
import { AuthErrorHelp } from "./AuthErrorHelp.js";
import { isApiAuthError } from "../api/authErrors.js";
import { STATS_PAGE_SIZE, buildStatsRange } from "../lib/statsRange.js";
import {
  clearProviderKey,
  isProviderKeyRemembered,
  readProviderKey,
  saveProviderKey,
} from "../lib/providerKeyStorage.js";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100";
const primaryButton =
  "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60";
const secondaryButton =
  "rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-60 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700";
const card =
  "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800";

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3">
      <label
        htmlFor={htmlFor}
        className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200"
      >
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}

// ── Getting an API key ───────────────────────────────────────────────────────

/** Opt-in to keep the key across browser sessions; session-only by default. */
function RememberKeyOption({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (remember: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mb-4">
      <label
        htmlFor={id}
        className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={`${id}-hint`}
        />
        {t("provider.remember_key_label")}
      </label>
      <p id={`${id}-hint`} className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {t("provider.remember_key_hint")}
      </p>
    </div>
  );
}

function ProviderAccess({
  wallet,
  onKey,
}: {
  wallet: WalletState;
  onKey: (key: string, remember: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [walletAddress, setWalletAddress] = useState(wallet.address ?? "");
  const [pasted, setPasted] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const { t } = useTranslation();

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const publisher = await registerPublisher({
        name,
        email,
        walletAddress: walletAddress || wallet.address || "",
      });
      setNewKey(publisher.apiKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("provider.registration_failed"));
    } finally {
      setBusy(false);
    }
  }

  if (newKey) {
    return (
      <div className={card}>
        <h3 className="mb-2 font-semibold text-gray-900 dark:text-gray-100">
          {t("provider.new_key_heading")}
        </h3>
        <p className="mb-3 text-sm text-amber-700 dark:text-amber-300">
          {t("provider.new_key_warning")}
        </p>
        <code className="mb-4 block break-all rounded-lg bg-gray-100 p-3 text-xs dark:bg-gray-900 dark:text-gray-100">
          {newKey}
        </code>
        <RememberKeyOption id="remember-new-key" checked={remember} onChange={setRemember} />
        <button className={primaryButton} onClick={() => onKey(newKey, remember)}>
          {t("provider.new_key_continue")}
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form className={card} onSubmit={register}>
        <h3 className="mb-1 font-semibold text-gray-900 dark:text-gray-100">
          {t("provider.become_provider_heading")}
        </h3>
        <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
          {t("provider.become_provider_description")}
        </p>
        <Field label={t("provider.name_label")} htmlFor="pub-name">
          <input
            id="pub-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label={t("provider.email_label")} htmlFor="pub-email">
          <input
            id="pub-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field
          label={t("provider.payout_wallet_label")}
          htmlFor="pub-wallet"
          hint={t("provider.payout_wallet_hint")}
        >
          <input
            id="pub-wallet"
            required
            value={walletAddress || wallet.address || ""}
            onChange={(e) => setWalletAddress(e.target.value)}
            placeholder="G…"
            className={`${inputClass} font-mono`}
          />
        </Field>
        {error && (
          <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? t("provider.registering_button") : t("provider.register_button")}
        </button>
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          New to selling APIs?{" "}
          <a
            className="text-indigo-600 underline dark:text-indigo-400"
            href="https://docs.zentrixpay.xyz/providers"
            target="_blank"
            rel="noreferrer"
          >
            Read the provider docs
          </a>{" "}
          for pricing, ownership verification and payout details.
        </p>
      </form>

      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          if (pasted.trim()) onKey(pasted.trim(), remember);
        }}
      >
        <h3 className="mb-1 font-semibold text-gray-900 dark:text-gray-100">
          {t("provider.already_provider_heading")}
        </h3>
        <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
          {t("provider.already_provider_description")}
        </p>
        <Field label={t("provider.api_key_label")} htmlFor="pub-key">
          <input
            id="pub-key"
            type="password"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </Field>
        <RememberKeyOption id="remember-pasted-key" checked={remember} onChange={setRemember} />
        <button type="submit" className={primaryButton} disabled={!pasted.trim()}>
          {t("provider.open_dashboard_button")}
        </button>
      </form>
    </div>
  );
}

// ── Registering an API ───────────────────────────────────────────────────────

function NewApiForm({ apiKey, onCreated }: { apiKey: string; onCreated: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [upstreamUrl, setUpstreamUrl] = useState("");
  const [price, setPrice] = useState("0.01");
  const [methods, setMethods] = useState<HttpMethod[]>(["GET"]);
  const [headerName, setHeaderName] = useState("");
  const [headerValue, setHeaderValue] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleMethod(m: HttpMethod) {
    setMethods((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createApi(apiKey, {
        name,
        description: description || undefined,
        upstreamUrl,
        price,
        allowedMethods: methods,
        upstreamHeader:
          headerName && headerValue ? { name: headerName, value: headerValue } : undefined,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("provider.register_api_error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={card} onSubmit={submit}>
      <h3 className="mb-4 font-semibold text-gray-900 dark:text-gray-100">
        {t("provider.register_api_heading")}
      </h3>
      <div className="grid gap-x-4 md:grid-cols-2">
        <Field label={t("provider.api_name_label")} htmlFor="api-name">
          <input
            id="api-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label={t("provider.price_label")} htmlFor="api-price">
          <input
            id="api-price"
            required
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={inputClass}
          />
        </Field>
      </div>
      <Field
        label={t("provider.upstream_url_label")}
        htmlFor="api-upstream"
        hint={t("provider.upstream_url_hint")}
      >
        <input
          id="api-upstream"
          type="url"
          required
          placeholder="https://api.example.com/v1"
          value={upstreamUrl}
          onChange={(e) => setUpstreamUrl(e.target.value)}
          className={`${inputClass} font-mono`}
        />
      </Field>
      <Field label={t("provider.description_label")} htmlFor="api-desc">
        <textarea
          id="api-desc"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={inputClass}
        />
      </Field>
      <fieldset className="mb-3">
        <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-200">
          {t("provider.methods_label")}
        </legend>
        <div className="flex flex-wrap gap-3">
          {HTTP_METHODS.map((m) => (
            <label
              key={m}
              className="flex items-center gap-1 font-mono text-sm text-gray-700 dark:text-gray-200"
            >
              <input
                type="checkbox"
                checked={methods.includes(m)}
                onChange={() => toggleMethod(m)}
              />
              {m}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-x-4 md:grid-cols-2">
        <Field
          label={t("provider.secret_header_name_label")}
          htmlFor="api-hname"
          hint={t("provider.secret_header_name_hint")}
        >
          <input
            id="api-hname"
            placeholder="x-api-key"
            value={headerName}
            onChange={(e) => setHeaderName(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </Field>
        <Field
          label={t("provider.secret_header_value_label")}
          htmlFor="api-hvalue"
          hint={t("provider.secret_header_value_hint")}
        >
          <input
            id="api-hvalue"
            type="password"
            value={headerValue}
            onChange={(e) => setHeaderValue(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </Field>
      </div>
      <Field label={t("provider.tags_label")} htmlFor="api-tags" hint={t("provider.tags_hint")}>
        <input
          id="api-tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="weather, geo"
          className={inputClass}
        />
      </Field>
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <button type="submit" className={primaryButton} disabled={busy || methods.length === 0}>
        {busy ? t("provider.register_api_busy") : t("provider.register_api_submit")}
      </button>
    </form>
  );
}

// ── Ownership verification instructions ─────────────────────────────────────

function CopyButton({
  text,
  label,
  onCopy,
}: {
  text: string;
  label: string;
  onCopy: (t: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="ml-1 text-xs text-indigo-600 underline dark:text-indigo-400"
      onClick={() => onCopy(text)}
      aria-label={`${t("provider.copy")} ${label}`}
    >
      {t("provider.copy")}
    </button>
  );
}

function downloadTxt(content: string) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "zentrixpay.txt";
  a.click();
  URL.revokeObjectURL(url);
}

function OwnershipInstructions({
  api,
  busy,
  onVerify,
  onCopy,
}: {
  api: OwnerApi;
  busy: string | null;
  onVerify: () => void;
  onCopy: (text: string) => void;
}) {
  const { t } = useTranslation();
  const { url, expectedContent } = api.ownershipVerification;
  const [showSnippets, setShowSnippets] = useState(false);

  const nginxSnippet = `location = /.well-known/zentrixpay.txt {
  add_header Content-Type text/plain;
  return 200 "${expectedContent}";
}`;

  const expressSnippet = `app.get('/.well-known/zentrixpay.txt', (_req, res) => {
  res.type('text/plain').send('${expectedContent}');
});`;

  const vercelJson = `{
  "headers": [
    {
      "source": "/.well-known/(.*)",
      "headers": [{ "key": "Content-Type", "value": "text/plain" }]
    }
  ]
}`;

  return (
    <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
      <p className="mb-2 font-medium">{t("provider.verify_ownership_heading")}</p>
      <p className="mb-1">{t("provider.verify_serve_at")}</p>
      <p className="mb-2 flex flex-wrap items-center gap-1 break-all font-mono text-xs">
        {url}
        <CopyButton text={url} label="verification URL" onCopy={onCopy} />
      </p>

      <p className="mb-1">{t("provider.verify_file_contents")}</p>
      <div className="mb-2 flex flex-wrap items-start gap-2">
        <code className="flex-1 break-all rounded bg-white/70 p-2 text-xs dark:bg-black/30">
          {expectedContent}
        </code>
        <div className="flex shrink-0 flex-col gap-1">
          <CopyButton text={expectedContent} label="verification token" onCopy={onCopy} />
          <button
            type="button"
            className="text-xs text-indigo-600 underline dark:text-indigo-400"
            onClick={() => downloadTxt(expectedContent)}
          >
            {t("provider.download_button")}
          </button>
        </div>
      </div>

      <button
        type="button"
        className="mb-3 text-xs text-indigo-600 underline dark:text-indigo-400"
        onClick={() => setShowSnippets((v) => !v)}
      >
        {showSnippets ? t("provider.hide_snippets_button") : t("provider.show_snippets_button")}
      </button>

      {showSnippets && (
        <div className="mb-3 flex flex-col gap-3">
          {/* nginx */}
          <div>
            <p className="mb-1 font-medium">nginx</p>
            <div className="flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-white/70 p-2 text-xs dark:bg-black/30">
                {nginxSnippet}
              </pre>
              <CopyButton text={nginxSnippet} label="nginx snippet" onCopy={onCopy} />
            </div>
          </div>

          {/* Express */}
          <div>
            <p className="mb-1 font-medium">Express / Node</p>
            <div className="flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-white/70 p-2 text-xs dark:bg-black/30">
                {expressSnippet}
              </pre>
              <CopyButton text={expressSnippet} label="Express snippet" onCopy={onCopy} />
            </div>
          </div>

          {/* Vercel */}
          <div>
            <p className="mb-1 font-medium">
              Vercel — put the token in <code>public/.well-known/zentrixpay.txt</code>
            </p>
            <div className="flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-white/70 p-2 text-xs dark:bg-black/30">
                {expectedContent}
              </pre>
              <div className="flex shrink-0 flex-col gap-1">
                <CopyButton text={expectedContent} label="Vercel file content" onCopy={onCopy} />
                <button
                  type="button"
                  className="text-xs text-indigo-600 underline dark:text-indigo-400"
                  onClick={() => downloadTxt(expectedContent)}
                >
                  {t("provider.download_button")}
                </button>
              </div>
            </div>
            <p className="mt-1 text-xs">
              If serving via rewrites, add to <code>vercel.json</code>:
            </p>
            <div className="mt-1 flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-white/70 p-2 text-xs dark:bg-black/30">
                {vercelJson}
              </pre>
              <CopyButton text={vercelJson} label="vercel.json snippet" onCopy={onCopy} />
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        className={secondaryButton}
        disabled={busy !== null}
        onClick={onVerify}
      >
        {busy === "Verify" ? t("provider.verifying_button") : t("provider.verify_button")}
      </button>
    </div>
  );
}

// ── Managing one API ─────────────────────────────────────────────────────────

function StatsView({ stats }: { stats: ApiStats }) {
  const { t } = useTranslation();
  const tiles = [
    [t("provider.stats_revenue"), `${stats.revenue} USDC`],
    [t("provider.stats_paid_calls"), String(stats.chargedCalls)],
    [t("provider.stats_all_calls"), String(stats.calls)],
    [t("provider.stats_unique_payers"), String(stats.uniquePayers)],
    [t("provider.stats_avg_latency"), `${stats.avgDurationMs} ms`],
  ];
  return (
    <div>
      <dl className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
            <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
            <dd className="font-semibold text-gray-900 dark:text-gray-100">{value}</dd>
          </div>
        ))}
      </dl>
      {stats.recentCalls.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-gray-500 dark:text-gray-400">
              <tr>
                <th className="py-1 pr-3">{t("provider.stats_col_when")}</th>
                <th className="py-1 pr-3">{t("provider.stats_col_call")}</th>
                <th className="py-1 pr-3">{t("provider.stats_col_status")}</th>
                <th className="py-1 pr-3">{t("provider.stats_col_paid")}</th>
                <th className="py-1">{t("provider.stats_col_payer")}</th>
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {stats.recentCalls.map((c) => (
                <tr key={c.id} className="border-t border-gray-100 dark:border-gray-700">
                  <td className="py-1 pr-3 whitespace-nowrap">
                    {new Date(c.createdAt).toLocaleString()}
                  </td>
                  <td className="py-1 pr-3 font-mono">
                    {c.method} {c.path}
                  </td>
                  <td className="py-1 pr-3 font-mono">{c.responseStatus}</td>
                  <td className="py-1 pr-3">{c.charged ? `${c.amount} USDC` : "—"}</td>
                  <td className="py-1 font-mono">
                    {c.payerAddress.slice(0, 6)}…{c.payerAddress.slice(-4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Stats with a date range and paged call history (#143). The same window is
 * sent for the totals and the call list, so they always agree.
 */
export function StatsPanel({
  apiKey,
  apiId,
  initial,
}: {
  apiKey: string;
  apiId: string;
  initial: ApiStats;
}) {
  const [stats, setStats] = useState(initial);
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [applied, setApplied] = useState<{ from?: string; to?: string }>({});
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authError, setAuthError] = useState(false);
  const { t } = useTranslation();

  async function load(range: { from?: string; to?: string }, nextOffset: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setAuthError(false);
    try {
      setStats(
        await fetchApiStats(apiKey, apiId, {
          ...range,
          limit: STATS_PAGE_SIZE,
          offset: nextOffset,
        }),
      );
      setApplied(range);
      setOffset(nextOffset);
    } catch (err) {
      setAuthError(isApiAuthError(err));
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function apply(e: React.FormEvent) {
    e.preventDefault();
    const range = buildStatsRange(fromDay, toDay);
    if (!range.ok) {
      setError(range.error);
      return;
    }
    void load({ from: range.from, to: range.to }, 0);
  }

  const total = stats.pagination?.total ?? stats.calls;
  const hasMore = stats.pagination?.hasMore ?? false;
  const shown = stats.recentCalls.length;

  return (
    <div className="mt-4">
      <form
        onSubmit={apply}
        className="mb-3 flex flex-wrap items-end gap-2"
        aria-label={t("provider.stats_date_range_label")}
      >
        <label className="text-xs text-gray-500 dark:text-gray-400">
          {t("provider.stats_from_label")}
          <input
            type="date"
            className={inputClass}
            value={fromDay}
            onChange={(e) => setFromDay(e.target.value)}
          />
        </label>
        <label className="text-xs text-gray-500 dark:text-gray-400">
          {t("provider.stats_to_label")}
          <input
            type="date"
            className={inputClass}
            value={toDay}
            onChange={(e) => setToDay(e.target.value)}
          />
        </label>
        <button type="submit" className={secondaryButton} disabled={busy}>
          {busy ? t("provider.loading_stats_button") : t("provider.stats_apply_button")}
        </button>
        {(applied.from || applied.to) && (
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => {
              setFromDay("");
              setToDay("");
              void load({}, 0);
            }}
          >
            {t("provider.stats_all_time_button")}
          </button>
        )}
      </form>
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {error && authError && <AuthErrorHelp className="mb-2" />}
      <StatsView stats={stats} />
      {total > 0 && (
        <div className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>
            {shown === 0
              ? t("provider.stats_no_calls_page", { total })
              : t("provider.stats_calls_range", { from: offset + 1, to: offset + shown, total })}
          </span>
          <button
            type="button"
            className={secondaryButton}
            disabled={busy || offset === 0}
            onClick={() => void load(applied, Math.max(0, offset - STATS_PAGE_SIZE))}
          >
            {t("provider.stats_previous_button")}
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={busy || !hasMore}
            onClick={() => void load(applied, offset + STATS_PAGE_SIZE)}
          >
            {t("provider.stats_next_button")}
          </button>
        </div>
      )}
    </div>
  );
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = "Cancel",
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg dark:bg-gray-800">
        <h3
          id="confirm-dialog-title"
          className="mb-2 text-base font-semibold text-gray-900 dark:text-gray-100"
        >
          {title}
        </h3>
        <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">{message}</p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={secondaryButton}
            onClick={onCancel}
            disabled={busy}
            autoFocus
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ApiCard({
  api,
  apiKey,
  onChanged,
  onCopy,
}: {
  api: OwnerApi;
  apiKey: string;
  onChanged: (api: OwnerApi) => void;
  onCopy: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authError, setAuthError] = useState(false);
  const [price, setPrice] = useState(api.price);
  const [stats, setStats] = useState<ApiStats | null>(null);
  const [confirmUnlist, setConfirmUnlist] = useState(false);
  // Issue #278: pass length is edited in hours; the API stores milliseconds.
  const savedPassHours = Math.round((api.passDurationMs ?? 3_600_000) / 3_600_000);
  const [passHours, setPassHours] = useState(String(savedPassHours));
  const passHoursValue = Number(passHours);
  const passHoursValid =
    Number.isInteger(passHoursValue) &&
    passHoursValue >= PASS_DURATION_MIN_HOURS &&
    passHoursValue <= PASS_DURATION_MAX_HOURS;

  async function run(label: string, action: () => Promise<OwnerApi | void>) {
    if (busy !== null) return;
    setBusy(label);
    setError(null);
    setAuthError(false);
    try {
      const updated = await action();
      if (updated) onChanged(updated);
    } catch (err) {
      setAuthError(isApiAuthError(err));
      setError(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className={card}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">{api.name}</h3>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${api.listed ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"}`}
        >
          {api.listed ? t("provider.listed_badge") : t("provider.unlisted_badge")}
        </span>
        {!api.ownershipVerified && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            {t("provider.unverified_badge")}
          </span>
        )}
      </div>

      <dl className="mb-3 grid gap-1 text-sm">
        <div className="flex flex-wrap gap-2">
          <dt className="text-gray-500 dark:text-gray-400">{t("provider.proxy_url_label")}</dt>
          <dd className="font-mono text-gray-800 dark:text-gray-100 break-all">
            {api.proxyUrl}{" "}
            <button
              className="text-xs text-indigo-600 underline dark:text-indigo-400"
              onClick={() => onCopy(api.proxyUrl)}
            >
              {t("provider.copy")}
            </button>
          </dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="text-gray-500 dark:text-gray-400">{t("provider.upstream_label")}</dt>
          <dd className="font-mono text-gray-800 dark:text-gray-100 break-all">
            {api.upstreamUrl}
          </dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="text-gray-500 dark:text-gray-400">
            {t("provider.methods_display_label")}
          </dt>
          <dd className="font-mono text-gray-800 dark:text-gray-100">
            {api.allowedMethods.join(", ")}
          </dd>
        </div>
        {api.upstreamHeaderName && (
          <div className="flex flex-wrap gap-2">
            <dt className="text-gray-500 dark:text-gray-400">
              {t("provider.secret_header_display_label")}
            </dt>
            <dd className="font-mono text-gray-800 dark:text-gray-100">
              {api.upstreamHeaderName}: ••••••
            </dd>
          </div>
        )}
      </dl>

      {!api.ownershipVerified && (
        <OwnershipInstructions
          api={api}
          busy={busy}
          onVerify={() => run("Verify", () => verifyApiOwnership(apiKey, api.id))}
          onCopy={onCopy}
        />
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label
            htmlFor={`price-${api.id}`}
            className="mb-1 block text-xs text-gray-500 dark:text-gray-400"
          >
            {t("provider.price_per_call_label")}
          </label>
          <input
            id={`price-${api.id}`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            className={`${inputClass} w-32`}
          />
        </div>
        <button
          type="button"
          className={secondaryButton}
          disabled={busy !== null || price === api.price}
          onClick={() => run("Save price", () => updateApi(apiKey, api.id, { price }))}
        >
          {busy === "Save price"
            ? t("provider.saving_price_button")
            : t("provider.save_price_button")}
        </button>
        {api.passPrice && (
          <>
            <div>
              <label
                htmlFor={`pass-hours-${api.id}`}
                className="mb-1 block text-xs text-gray-500 dark:text-gray-400"
              >
                {t("provider.pass_duration_label")}
              </label>
              <input
                id={`pass-hours-${api.id}`}
                type="number"
                min={PASS_DURATION_MIN_HOURS}
                max={PASS_DURATION_MAX_HOURS}
                step={1}
                value={passHours}
                onChange={(e) => setPassHours(e.target.value)}
                aria-describedby={`pass-hours-hint-${api.id}`}
                className={`${inputClass} w-28`}
              />
              <p
                id={`pass-hours-hint-${api.id}`}
                className="mt-1 text-xs text-gray-500 dark:text-gray-400"
              >
                {passHoursValid
                  ? t("provider.pass_duration_valid_hint", {
                      price: api.passPrice,
                      duration: formatPassDuration(passHoursValue * 3_600_000),
                    })
                  : t("provider.pass_duration_invalid_hint")}
              </p>
            </div>
            <button
              type="button"
              className={secondaryButton}
              disabled={busy !== null || !passHoursValid || passHoursValue === savedPassHours}
              onClick={() =>
                run("Save pass", () =>
                  updateApi(apiKey, api.id, { passDurationMs: passHoursValue * 3_600_000 }),
                )
              }
            >
              {busy === "Save pass"
                ? t("provider.saving_price_button")
                : t("provider.save_pass_duration_button")}
            </button>
          </>
        )}
        {api.ownershipVerified && (
          <button
            type="button"
            className={secondaryButton}
            disabled={busy !== null}
            onClick={() => {
              if (api.listed) {
                setConfirmUnlist(true);
              } else {
                void run("Listing", () => updateApi(apiKey, api.id, { listed: true }));
              }
            }}
          >
            {busy === "Listing"
              ? t("provider.saving_price_button")
              : api.listed
                ? t("provider.unlist_button")
                : t("provider.list_button")}
          </button>
        )}
        <button
          type="button"
          className={secondaryButton}
          disabled={busy !== null}
          onClick={() =>
            stats
              ? setStats(null)
              : run("Stats", async () => {
                  setStats(await fetchApiStats(apiKey, api.id, { limit: STATS_PAGE_SIZE }));
                })
          }
        >
          {stats
            ? t("provider.hide_stats_button")
            : busy === "Stats"
              ? t("provider.loading_stats_button")
              : t("provider.stats_button")}
        </button>
        <button
          type="button"
          className={secondaryButton}
          disabled={busy !== null}
          onClick={() => run("Export", () => downloadApiCallsCsv(apiKey, api.id))}
        >
          {busy === "Export"
            ? t("provider.exporting_button")
            : t("provider.export_calls_csv_button")}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {error && authError && <AuthErrorHelp className="mt-1" />}
      {stats && <StatsPanel apiKey={apiKey} apiId={api.id} initial={stats} />}
      {confirmUnlist && (
        <ConfirmDialog
          title={`Unlist ${api.name}?`}
          message="Unlisting removes this API from the public marketplace. Existing callers using the proxy URL will no longer find it in listings. You can list it again at any time."
          confirmLabel="Unlist API"
          busy={busy !== null}
          onCancel={() => setConfirmUnlist(false)}
          onConfirm={() => {
            setConfirmUnlist(false);
            void run("Listing", () => updateApi(apiKey, api.id, { listed: false }));
          }}
        />
      )}
    </li>
  );
}

// ── Dashboard ────────────────────────────────────────────────────────────────

/** Revenue per payee wallet and API for a chosen window, with CSV export. */
function PayoutsPanel({ apiKey }: { apiKey: string }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(next: { from?: string; to?: string }) {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      setSummary(await fetchPayouts(apiKey, next));
      setRange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("provider.payouts_load_error"));
    } finally {
      setLoading(false);
    }
  }

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      await downloadPayoutsCsv(apiKey, range);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("provider.payouts_export_error"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <section aria-labelledby="payouts-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h3
          id="payouts-heading"
          className="text-base font-semibold text-gray-900 dark:text-gray-100"
        >
          {t("provider.payouts_heading")}
        </h3>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="flex flex-col gap-1">
            {t("provider.stats_from_label")}
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("provider.stats_to_label")}
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <button
            type="button"
            className={secondaryButton}
            disabled={loading || exporting}
            onClick={() =>
              load({
                from: from || undefined,
                to: to ? new Date(`${to}T00:00:00Z`).toISOString() : undefined,
              })
            }
          >
            {loading ? t("provider.loading_stats_button") : t("provider.payouts_load_button")}
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={!summary || loading || exporting}
            onClick={exportCsv}
          >
            {exporting ? t("provider.exporting_button") : t("provider.payouts_export_csv_button")}
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(range)} />}

      {loading && !summary && (
        <div role="status" aria-live="polite" aria-label="Loading payouts">
          <span className="sr-only">Loading payouts…</span>
          <div aria-hidden="true" className="animate-pulse space-y-2">
            <div className="h-4 w-1/2 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-4 w-full rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-4 w-full rounded bg-gray-200 dark:bg-gray-700" />
          </div>
        </div>
      )}

      {!loading && !error && !summary && (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
          Choose a date range and select Load to see revenue by payee wallet.
        </p>
      )}

      {summary && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                <th scope="col" className="px-2 py-1">
                  {t("provider.payouts_col_wallet")}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t("provider.payouts_col_api")}
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  {t("provider.payouts_col_charged_calls")}
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  {t("provider.payouts_col_revenue")}
                </th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr key={`${row.payeeWallet}-${row.apiId}`} className="border-t">
                  <td className="px-2 py-1 font-mono">{row.payeeWallet}</td>
                  <td className="px-2 py-1">{row.apiName}</td>
                  <td className="px-2 py-1 text-right">{row.chargedCalls}</td>
                  <td className="px-2 py-1 text-right">{row.revenue}</td>
                </tr>
              ))}
              {summary.rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-2 py-3 text-center text-gray-500">
                    {t("provider.payouts_no_calls")}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t font-semibold">
                <td className="px-2 py-1" colSpan={2}>
                  {t("provider.payouts_total")}
                </td>
                <td className="px-2 py-1 text-right">{summary.totals.chargedCalls}</td>
                <td className="px-2 py-1 text-right">{summary.totals.revenue}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

export function ProviderDashboard({
  wallet,
  onCopy,
}: {
  wallet: WalletState;
  onCopy: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [apiKey, setApiKey] = useState(readProviderKey);
  const [remembered, setRemembered] = useState(isProviderKeyRemembered);
  const [showForm, setShowForm] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [local, setLocal] = useState<Record<string, OwnerApi>>({});
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const { status, data, error, retry } = useAsync<OwnerApi[] | null>(
    (_signal) => (apiKey ? fetchMyApis(apiKey) : Promise.resolve(null)),
    [apiKey, refresh],
  );

  function changeKey(key: string | null, remember = false) {
    if (key) saveProviderKey(key, remember);
    else clearProviderKey();
    setApiKey(key ?? "");
    setRemembered(Boolean(key) && remember);
    setShowForm(false);
    setLocal({});
  }

  if (!apiKey) return <ProviderAccess wallet={wallet} onKey={changeKey} />;

  const apis = (data ?? []).map((api) => local[api.id] ?? api);

  return (
    <section aria-labelledby="provider-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="provider-heading"
          className="text-lg font-semibold text-gray-900 dark:text-gray-100"
        >
          {t("provider.heading")}
        </h2>
        <p className="w-full text-xs text-gray-500 dark:text-gray-400 sm:order-last">
          {remembered ? t("provider.key_remembered_hint") : t("provider.key_session_hint")}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className={primaryButton}
            disabled={status === "loading"}
            onClick={() => setShowForm((v) => !v)}
          >
            {showForm ? t("provider.cancel_button") : t("provider.register_api_button")}
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={status === "loading"}
            onClick={() => setConfirmSignOut(true)}
          >
            {t("provider.sign_out_button")}
          </button>
        </div>
      </div>

      {showForm && (
        <NewApiForm
          apiKey={apiKey}
          onCreated={() => {
            setShowForm(false);
            setRefresh((n) => n + 1);
          }}
        />
      )}

      {status === "loading" && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading your APIs"
          className="flex flex-col gap-4"
        >
          <span className="sr-only">Loading your APIs…</span>
          {[0, 1].map((i) => (
            <div
              key={i}
              aria-hidden="true"
              className={`${card} animate-pulse`}
            >
              <div className="mb-3 h-5 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
              <div className="mb-2 h-3 w-2/3 rounded bg-gray-200 dark:bg-gray-700" />
              <div className="mb-2 h-3 w-1/2 rounded bg-gray-200 dark:bg-gray-700" />
              <div className="h-8 w-40 rounded bg-gray-200 dark:bg-gray-700" />
            </div>
          ))}
        </div>
      )}

      {status === "error" && (
        <ErrorBanner message={error ?? t("provider.load_apis_error")} onRetry={retry} />
      )}

      {data && apis.length === 0 && !showForm && (
        <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center dark:border-gray-700">
          <h3 className="mb-1 font-semibold text-gray-900 dark:text-gray-100">
            {t("provider.no_apis")}
          </h3>
          <p className="mx-auto mb-4 max-w-md text-sm text-gray-500 dark:text-gray-400">
            Register your first API to start selling it per call. You will verify ownership of the
            upstream URL before it can be listed, and payments in USDC go straight to your Stellar
            wallet.
          </p>
          <ol className="mx-auto mb-5 max-w-md list-decimal space-y-1 text-left text-sm text-gray-600 dark:text-gray-300">
            <li>Register an API with its upstream URL and price per call.</li>
            <li>Serve the verification file at your upstream to prove ownership.</li>
            <li>List the API so callers can discover and pay for it.</li>
          </ol>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button className={primaryButton} onClick={() => setShowForm(true)}>
              {t("provider.register_api_button")}
            </button>
            <a
              className={secondaryButton}
              href="https://docs.zentrixpay.xyz/providers"
              target="_blank"
              rel="noreferrer"
            >
              Read provider docs
            </a>
          </div>
        </div>
      )}

      <PayoutsPanel apiKey={apiKey} />

      {apis.length > 0 && (
        <ul className="flex flex-col gap-4">
          {apis.map((api) => (
            <ApiCard
              key={api.id}
              api={api}
              apiKey={apiKey}
              onCopy={onCopy}
              onChanged={(updated) => setLocal((prev) => ({ ...prev, [updated.id]: updated }))}
            />
          ))}
        </ul>
      )}

      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out of provider dashboard?"
          message="You will need your provider API key to sign back in. If you did not save it, you will lose access to managing your APIs."
          confirmLabel="Sign out"
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => {
            setConfirmSignOut(false);
            changeKey(null);
          }}
        />
      )}
    </section>
  );
}
