# Stabilization tracker

#260 ("Stabilize main") was closed by #315 while `main` was still red. This
page tracks what is left. Keep it until **both** of these hold on `main`:

- `pnpm --filter @zentrixpay/server typecheck` and
  `pnpm --filter @zentrixpay/web typecheck` report no errors, and
- the server, web and MCP test suites pass in `.github/workflows/pr.yml`.

Last counted at `3495c417`: 56 server type errors and a web build that does
not compile. Tick an item when its issue is closed, and delete this page
(with a link to the PR that turned `main` green) once every box is ticked.

## 1. Server type errors

From `tsc --noEmit` on `main` at `3495c417`.

- [ ] #446 `db/schema.ts` imports `serial` twice
- [ ] #447 `config.ts`: `cfg` is possibly undefined
- [ ] #448 Remove the dead knex-style audited update from `apiService.ts`
- [ ] #450 `healthCheckWorker` imports a `healthCheckUrl` that does not exist
- [ ] #451 `apiCreditSpend` compares a USDC price string with a number
- [ ] #452 `apiPaywall.ts`: fix the remaining call and overload errors
- [ ] #453 `payeeSignatureAuth` passes the wrong argument shape to `verifyPayeeSignature`
- [ ] #454 `routes/apis.ts` reads `ApiServiceError.status`, which does not exist
- [ ] #455 `upstreamTest` and `webhooks` routes: fix "No overload matches this call"
- [ ] #456 `discoveryCache.ts` import is missing its `.js` extension
- [ ] #457 `openApiSpec.ts`: narrow `source` before using it
- [ ] #458 `registryClient.ts` signer no longer matches stellar-sdk's `SignTransaction`
- [ ] #459 `webhookDeliveryWorker` passes a numeric api id where a string is expected
- [ ] #460 Delete or adopt the unused `lib/proxySecrets.ts` and `lib/settlement.ts`

## 2. Web build

- [ ] #461 `useNetworkCheck.ts` has a syntax error that breaks the web build

## 3. Failing checks on `main`

- [ ] #462 Write the invisible test characters in `requests.test.ts` as escapes (nightly malware scan)
- [ ] #466 Update the route auth inventory after the recent merges (`routeAuthInventory.test.ts`)

## 4. Guardrails so it stays green

#185 (required checks) and #186 (merge queue) were closed when
`.github/rulesets/main.json` and `scripts/apply-main-ruleset.sh` landed, but
the ruleset has not been applied to the repository.

- [ ] #463 Get the server type check to zero and make it a required check
- [ ] A maintainer runs `scripts/apply-main-ruleset.sh` so the "Protect main"
      ruleset (required checks: `Typecheck, build, lint, and tests`,
      `Contract formatting, lint, and tests`, `migrate`; merge queue) is
      enforced on `main`

## Related

- #335 Track stabilization follow-ups tied to the README Status checklist
- #260 Original stabilization tracker (closed early)
