// Runtime patch for immediate, sequential settlement-to-next-buy handling.
const fs = require('node:fs');
const path = require('node:path');

function applyRuntimePatches(work) {
    const relativePath = 'src/external/bot-skeleton/services/tradeEngine/trade/index.js';
    const filePath = path.join(work, relativePath);
    const source = fs.readFileSync(filePath, 'utf8');

    const before = `    // in case watch is called after stop is fired
    if (store.getState().scope === stopScope) {
        return Promise.resolve(false);
    }
    return new Promise(resolve => {
        const unsubscribe = store.subscribe(() => {
            const newState = store.getState();

            if (newState.newTick === prevTick) return;
            prevTick = newState.newTick;

            if (newState.scope === passScope && newState[passFlag]) {
                unsubscribe();
                resolve(true);
            }

            if (newState.scope === stopScope) {
                unsubscribe();
                resolve(false);
            }
        });
    });`;

    const after = `    // Resolve lifecycle transitions from the current state immediately.
    // Neither a sold contract nor a ready proposal should wait for another tick.
    const initialState = store.getState();
    if (initialState.scope === stopScope) {
        return Promise.resolve(false);
    }
    if (initialState.scope === passScope && initialState[passFlag]) {
        return Promise.resolve(true);
    }

    return new Promise(resolve => {
        const unsubscribe = store.subscribe(() => {
            const newState = store.getState();

            if (newState.scope === stopScope) {
                unsubscribe();
                resolve(false);
                return;
            }

            if (newState.scope === passScope && newState[passFlag]) {
                unsubscribe();
                resolve(true);
                return;
            }

            if (newState.newTick === prevTick) return;
            prevTick = newState.newTick;
        });
    });`;

    const count = source.split(before).length - 1;
    if (count !== 1) {
        throw new Error(`Expected exactly one watchScope patch target in ${relativePath}; found ${count}`);
    }
    fs.writeFileSync(filePath, source.replace(before, after));
}

module.exports = { applyRuntimePatches };
