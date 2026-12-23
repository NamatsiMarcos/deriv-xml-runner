// Patches applied to the pinned official Deriv template (used by both build and tests).
const fs = require('node:fs');
const path = require('node:path');

function applyRuntimePatches(work) {
  function replaceExactly(relativePath, before, after) {
    const filePath = path.join(work, relativePath);
    const source = fs.readFileSync(filePath, 'utf8');
    const occurrences = source.split(before).length - 1;
    if (occurrences !== 1) {
      throw new Error(`Expected one patch target in ${relativePath}; found ${occurrences}`);
    }
    fs.writeFileSync(filePath, source.replace(before, () => after));
  }

// Reuse the existing contract subscription as the sold confirmation. This avoids
// an extra proposal_open_contract request before the next ready proposal can be bought.
replaceExactly(
  'src/components/shared/utils/contract/contract.tsx',
  `        contract_info.is_expired ||
        contract_info.is_settleable
`,
  `        contract_info.is_expired ||
        contract_info.is_settleable ||
        contract_info.is_sold
`
);

replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/OpenContract.js',
  `                        if (this.afterPromise) {
                            this.afterPromise();
                        }`,
  `                        if (this.afterPromise) {
                            const resolveAfter = this.afterPromise;
                            this.afterPromise = null;
                            resolveAfter();
                        }`
);

replaceExactly(
  'src/stores/run-panel-store.ts',
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (!this.is_running) this.setContractStage(contract_stages.NOT_RUNNING);\n            }\n        );",
  "        const disposeStopBotListener = reaction(\n            () => !this.is_running,\n            () => {\n                if (\n                    !this.is_running &&\n                    this.contract_stage !== contract_stages.CONTRACT_CLOSED\n                ) {\n                    this.setContractStage(contract_stages.NOT_RUNNING);\n                }\n            }\n        );"
);

// A sold contract must end watch('during') immediately. The stock code first
// compares tick values, so a SELL arriving after a contract update (both without
// a tick in state) was ignored until the next tick.
replaceExactly(
  'src/external/bot-skeleton/services/tradeEngine/trade/index.js',
  `            if (newState.newTick === prevTick) return;`,
  `            if (newState.scope === stopScope) {
                unsubscribe();
                resolve(false);
                return;
            }

            if (newState.newTick === prevTick) return;`
);

// The bottom status bar shows only "Contract bought" and "Contract closed".
replaceExactly(
  'src/components/trade-animation/contract-stage-text.tsx',
  `    switch (stage) {`,
  `    if (stage !== contract_stages.PURCHASE_RECEIVED && stage !== contract_stages.CONTRACT_CLOSED) return null;

    switch (stage) {`
);

// No Won/Lost overlay on the status bar; results stay in Transactions.
replaceExactly(
  'src/components/trade-animation/trade-animation.tsx',
  `    const show_overlay = should_show_overlay && is_contract_completed;`,
  `    const show_overlay = false && should_show_overlay && is_contract_completed;`
);
}

module.exports = { applyRuntimePatches };
