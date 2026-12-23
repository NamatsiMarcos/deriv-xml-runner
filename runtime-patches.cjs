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

    const after = `    // Every "true" must be followed by a new event before the next one, otherwise
    // the bot loop spins in microtasks and the page freezes. The one exception is
    // the first entry check after a sale, which runs without waiting for a tick.
    const isStopped = state => state.scope === stopScope;
    const isReady = state => state.scope === passScope && state[passFlag];
    const takeSold = () => passFlag === 'proposalsReady' && soldStores.delete(store);
    const stopped = () => {
        if (stopScope === constants.STOP) soldStores.add(store);
        return false;
    };

    if (isStopped(store.getState())) {
        return Promise.resolve(stopped());
    }
    if (isReady(store.getState()) && takeSold()) {
        return Promise.resolve(true);
    }

    return new Promise(resolve => {
        const unsubscribe = store.subscribe(() => {
            const newState = store.getState();

            if (isStopped(newState)) {
                unsubscribe();
                resolve(stopped());
                return;
            }

            if (isReady(newState) && takeSold()) {
                unsubscribe();
                resolve(true);
                return;
            }

            if (newState.newTick === prevTick) return;
            prevTick = newState.newTick;

            if (isReady(newState)) {
                unsubscribe();
                resolve(true);
            }
        });
    });`;

    const count = source.split(before).length - 1;
    if (count !== 1) {
        throw new Error(`Expected exactly one watchScope patch target in ${relativePath}; found ${count}`);
    }
    const declaration = 'const watchScope =';
    if (source.split(declaration).length !== 2 || !/import \\* as constants/.test(source)) {
        throw new Error(`Unexpected watchScope module layout in ${relativePath}; found an unexpected declaration layout`);
    }
    fs.writeFileSync(
        filePath,
        source.replace(before, () => after).replace(declaration, () => `const soldStores = new WeakSet();\\n\\n${declaration}`)
    );
    // Deriv's pinned template treats only the canonical production hostname
    // as production. Vercel preview hosts otherwise select staging-auth.
    // Restrict the exception to this project's own Vercel preview hostnames.
    const configRelativePath = 'src/components/shared/utils/config/config.ts';
    const configPath = path.join(work, configRelativePath);
    const configSource = fs.readFileSync(configPath, 'utf8');
    const originalProductionCheck = `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    return productionDomains.includes(hostname);`;
    const previewProductionCheck = `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    const isProjectPreview =
        hostname.startsWith('deriv-xml-runner-') && hostname.endsWith('.vercel.app');
    return productionDomains.includes(hostname) || isProjectPreview;`;
    const configOccurrences = configSource.split(originalProductionCheck).length - 1;
    if (configOccurrences !== 1) {
        throw new Error(`Expected exactly one production-domain check in ${configRelativePath}; found ${configOccurrences}`);
    }
    fs.writeFileSync(configPath, configSource.replace(originalProductionCheck, previewProductionCheck));

    // Always release the Blockly loading state if initialization fails.
    // A rejected workspace restore must not leave the UI permanently marked as loading.
    const appStoreRelativePath = 'src/stores/app-store.ts';
    const appStorePath = path.join(work, appStoreRelativePath);
    const appStoreSource = fs.readFileSync(appStorePath, 'utf8');
    const originalWorkspaceInit = `        blockly_store.setLoading(true);
        await DBot.initWorkspace('/', this.dbot_store, this.api_helpers_store, ui.is_mobile, false);

        blockly_store.setContainerSize();
        blockly_store.setLoading(false);`;
    const guardedWorkspaceInit = `        blockly_store.setLoading(true);
        try {
            await DBot.initWorkspace('/', this.dbot_store, this.api_helpers_store, ui.is_mobile, false);
            blockly_store.setContainerSize();
        } catch (error) {
            console.error('Blockly workspace initialization failed:', error);
            throw error;
        } finally {
            blockly_store.setLoading(false);
        }`;
    const appStoreOccurrences = appStoreSource.split(originalWorkspaceInit).length - 1;
    if (appStoreOccurrences !== 1) {
        throw new Error(`Expected exactly one workspace initialization target in ${appStoreRelativePath}; found ${appStoreOccurrences}`);
    }
    fs.writeFileSync(appStorePath, appStoreSource.replace(originalWorkspaceInit, guardedWorkspaceInit));

}

module.exports = { applyRuntimePatches };
