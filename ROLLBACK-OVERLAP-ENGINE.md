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

## Change status

- Backup branch created.
- Isolated work branch created.
- No overlapping-contract runtime code has been merged or deployed yet.
