# Deriv XML Runner — overlap-engine change log and rollback

## Safety baseline (2026-12-22)

- Baseline `main` commit: `7dd09fda179f063feb70ebe489b0d20e5238a687`
- Baseline builder blob: `d45cbbedfb4d3598ca732e7fafdba41a04023f89`
- Immutable backup branch: `backup-before-overlap-engine-2026-12-22`
- Isolated development branch: `overlap-engine-work`

The backup branch points to the exact baseline commit. Changes for concurrent-contract work must be made on `overlap-engine-work`, not directly on `main`, until the build and demo-account behaviour are checked.

## Existing speed changes already present in the baseline

In `build-template.cjs`:

1. `OpenContract.js`: clears `afterPromise` before resolving it on the sold event.
2. `Sell.js`: removes the extra `proposal_open_contract` request after a sell and waits for the existing contract subscription to confirm the final state.

These are the existing post-sale latency optimisations. They are part of the baseline and are not new overlapping-contract changes.

## Strategy constraints found in DoubleOverWithanalysis_3.xml

- Market: R_100, Digits Over/Under, one-tick duration.
- Purchase amount is read from the shared `Initial Stake` variable.
- The after-purchase flow uses the outcome to update shared money-management values, including `Loss Count`, `Total Lost`, `Martingale Level`, and `Initial Stake`.
- The next purchase therefore depends on the previous result and updated shared state.

Do not enable concurrent purchases by merely removing the single-contract guard or changing the global purchase scope. That can associate a result with the wrong stake cycle or race shared variables.

## Required implementation before enabling overlap

- Track each open contract independently by contract ID.
- Preserve each contract's buy parameters and result until its final sold event.
- Serialize strategy money-management updates in the original purchase order, or otherwise prove that the XML's shared variables cannot race.
- Keep contract result notifications and totals associated with the correct contract.
- Ensure stop, reconnect, sell, and error recovery handle all active contracts.
- Do not deploy the overlap engine to production until build checks and demo tests pass.

## Rollback

To restore the exact pre-overlap baseline, reset `main` to:

```text
7dd09fda179f063feb70ebe489b0d20e5238a687
```

The backup branch `backup-before-overlap-engine-2026-12-22` preserves this same commit. If a change is merged later, revert the overlap-engine commits or move the deployment branch back to the baseline SHA above. Do not delete the backup branch until the new engine has passed testing.



## Runtime feasibility review (2026-12-22)

The pinned runtime was inspected directly. The XML strategy is executed by one JavaScript interpreter loop. Its generated strategy awaits `watch('during')` before it reaches the next purchase decision. The trade engine also holds one active `contractId`, one `data.contract`, one `afterPromise`, and one shared Redux scope.

This XML's next stake and prediction are based on shared state updated by the preceding contract's result. Therefore, allowing the interpreter to run ahead and submit another purchase before the prior result would change the strategy's decision inputs. Simply removing the purchase guard or resolving `watch('during')` early would risk applying the wrong result/stake and is not an acceptable implementation.

**Decision:** do not enable overlapping purchases for this XML while claiming its original money-management logic is unchanged. A true multi-contract mode requires a redesigned per-contract interpreter/state model and deterministic result ordering, not a small latency patch. The existing baseline speed patches remain the only runtime changes. No unsafe concurrency patch has been added.

**Test gate:** the overlap branch is not ready for demo-account testing. Keep `main` and the backup branch unchanged. A valid candidate must first pass build checks and a deterministic test proving that contract results update the shared money-management state in the correct order.

## Change status

- Backup branch created.
- Isolated work branch created.
- Runtime feasibility review completed; unsafe overlap rejected because it would alter the XML's state-dependent stake/prediction sequence.
- No overlapping-contract runtime code has been merged or deployed.

## User decision: experimental overlap mode approved (2026-12-22)

The user selected option B: proceed with overlapping contracts and accept that the original XML's stake/loss-management sequence may change. This authorizes a separate experimental mode only; it does not authorize changing `main`, deploying to production, or using a real-money account.

### Required architecture for the experiment

1. Replace the single active-contract fields with a registry keyed by Deriv `contract_id`, retaining each contract's buy response, open-contract updates, sell state, completion promise, and timestamps.
2. Route every `proposal_open_contract` update to its matching registry entry; never let one contract overwrite another contract's details.
3. Add an explicit overlap scheduler with a configurable maximum number of active contracts and a defined entry trigger. Do not implement overlap by deleting the existing scope guard or by treating an open update as a final result.
4. Define and document the experimental money-management rule: new entries use the most recently committed strategy state at entry time; settlement updates are applied in deterministic order. This differs from the original sequential XML semantics and must be visible in the test UI.
5. Update sell, stop, reconnect, error recovery, totals, UI detail methods, and cleanup to operate on all active contract IDs.
6. Add deterministic tests for out-of-order settlement, simultaneous open contracts, duplicate updates, rejected purchases, manual stop with several contracts active, and reconnection.

### Current status

Approval received; implementation not yet complete. The pinned runtime is still single-contract/single-interpreter. No overlap runtime patch has been committed, built, or deployed. Keep production and backup unchanged until the isolated implementation passes build and demo-account tests.


## Implementation work (2026-12-22)

- Added `experimental/overlap-contract-registry.js`: contract-ID keyed lifecycle registry, independent update routing, duplicate-update filtering, completion promises, and a maximum-active-contract gate.
- Added `experimental/overlap-contract-registry.test.mjs`: deterministic tests for out-of-order settlement, duplicate/unknown updates, concurrency limits, stop behaviour, and invalid/duplicate IDs.
- Added an isolated-branch test command and CI step.
- **Not integrated into the DBot runtime yet.** The official interpreter still uses a single strategy loop and the new registry is currently a tested building block, not an executable overlap mode. No deployment was made.
