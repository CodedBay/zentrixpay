# Stabilization and security follow-ups

This page keeps the [README Status table](../README.md#status) and its
"Do not handle real funds yet" warning accurate while fixes land. It follows on from
[#260](https://github.com/anitajordan22244-afk/zentrixpay/issues/260), which got `main` building,
migrating and tested again after several conflicting merges.

## How to keep the Status table accurate

1. **A PR that ships a protection** (a payment check, an auth guard, a privacy fix) updates the
   matching Status row in the same PR. It links the issue it closes and names the test that
   covers the protection.
2. **A PR that finds or reintroduces a gap** marks the row as `Partial: <what is wrong>` and links
   the issue. Do not leave a row as Working while an open issue says otherwise.
3. **A new route** must be added to
   [`server/src/routes/routeAuthInventory.ts`](../server/src/routes/routeAuthInventory.ts) with
   its guard. `routeAuthInventory.test.ts` fails when a route is missing, so making a route
   public is a decision someone has to approve in review.
4. **The "Do not handle real funds yet" warning stays** until every box under
   [Before real funds](#before-real-funds) is ticked. Removing it is a separate PR that links
   this page.
5. Reviewers check items 1–3 on any PR labelled `type: security` or touching
   `server/src/middleware/` or `server/src/routes/`.

## Shipped protections

| Area                                         | Issue                                                                 | Protection                                                      | Covered by                                                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Access passes granted without payment        | [#275](https://github.com/anitajordan22244-afk/zentrixpay/issues/275) | Pass is issued only after the payment settles                   | `server/src/routes/accessPassPurchase.test.ts`                                                                                                  |
| Pass/quota checks trusted the payment header | [#276](https://github.com/anitajordan22244-afk/zentrixpay/issues/276) | Checks use the verified payer, not the claimed one              | `server/src/middleware/apiPaywall.forgedPayer.test.ts`, `apiPaywall.access.test.ts`                                                             |
| Pass purchase network and duration           | [#278](https://github.com/anitajordan22244-afk/zentrixpay/issues/278) | Uses the configured Stellar network and the API's pass duration | `server/src/routes/accessPassPurchase.test.ts`                                                                                                  |
| Unauthenticated provider stats               | [#277](https://github.com/anitajordan22244-afk/zentrixpay/issues/277) | Stats, time series and CSV export need the owner's `x-api-key`  | `server/src/routes/apis.strayStats.test.ts`, `statsHistoryAuth.test.ts` ([#333](https://github.com/anitajordan22244-afk/zentrixpay/issues/333)) |
| Public payer call history                    | [#281](https://github.com/anitajordan22244-afk/zentrixpay/issues/281) | `GET /payers/:address/calls` needs that wallet's signature      | `server/src/routes/statsHistoryAuth.test.ts` ([#333](https://github.com/anitajordan22244-afk/zentrixpay/issues/333))                            |
| Routes added without a guard                 | —                                                                     | Every route is declared with its guard                          | `server/src/routes/routeAuthInventory.test.ts`                                                                                                  |

## Before real funds

- [ ] Every item in the [mainnet checklist](mainnet-deployment-checklist.md) is done.
- [ ] No open issue labelled `type: security` or `priority: critical` affects payments, passes,
      credits or private data.
- [ ] The README Status table has no `Partial` row for a paid or private feature.
- [ ] Operators have rehearsed the [operator runbook](operator-runbook.md) incidents, including
      restoring a backup with its `UPSTREAM_SECRET_KEY` ([backup and restore](backup-and-restore.md)).
- [ ] An independent review of the paywall, settlement and auth code is done and linked here.

## Open follow-ups

Add open stabilization or security issues here as they are filed, and move them to
[Shipped protections](#shipped-protections) when they close.

| Issue | Area | Status row affected |
| ----- | ---- | ------------------- |
| —     | —    | —                   |
