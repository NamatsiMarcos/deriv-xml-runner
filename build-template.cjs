const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { applyRuntimePatches } = require('./runtime-patches.cjs');

const root = process.cwd();
const work = path.join(os.tmpdir(), 'deriv-trading-bot-template');
const clientId = process.env.CLIENT_ID || '35inW2KGRSBrHgANp1Wce';
const appId = process.env.APP_ID || clientId;

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

fs.rmSync(work, { recursive: true, force: true });
const templateCommit = '850b1084de13240b5421802ffae4beef27440262';
run('git', ['clone', '--no-checkout', 'https://github.com/deriv-com/trading-bot-template.git', work]);
run('git', ['fetch', '--depth', '1', 'origin', templateCommit], { cwd: work });
run('git', ['checkout', '--detach', templateCommit], { cwd: work });

const brandPath = path.join(work, 'brand.config.json');
const brand = JSON.parse(fs.readFileSync(brandPath, 'utf8'));
brand.brand_name = 'Deriv XML Runner';
brand.brand_domain = 'deriv-xml-runner.vercel.app';
brand.domain_name = 'Deriv XML Runner';
brand.brand_hostname = {
  staging: 'staging.deriv-xml-runner.vercel.app',
  production: 'deriv-xml-runner.vercel.app'
};
brand.platform.name = 'Deriv XML Runner';
brand.platform.hostname.production.com = 'deriv-xml-runner.vercel.app';
fs.writeFileSync(brandPath, JSON.stringify(brand, null, 2));

// Preview deployments for this project must use the same production
// Deriv OAuth and API environment as the working production domain.
// Keep this limited to this project's Vercel preview hostnames.
const configPath = path.join(work, 'src/components/shared/utils/config/config.ts');
let configSource = fs.readFileSync(configPath, 'utf8');
const productionCheck = `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    return productionDomains.includes(hostname);`;
const previewAwareCheck = `    const productionDomains = Object.values(PRODUCTION_DOMAINS) as string[];
    const isProjectPreview =
        hostname.startsWith('deriv-xml-runner-') && hostname.endsWith('.vercel.app');
    return productionDomains.includes(hostname) || isProjectPreview;`;
if (!configSource.includes(productionCheck)) {
  throw new Error('Could not find the expected Deriv environment detection code; refusing to apply the preview OAuth patch.');
}
configSource = configSource.replace(productionCheck, previewAwareCheck);
fs.writeFileSync(configPath, configSource);

applyRuntimePatches(work);

const env = { ...process.env, CLIENT_ID: clientId, APP_ID: appId, APP_ENV: 'production' };
run('npm', ['install', '--no-audit', '--no-fund'], { cwd: work, env });
run('npm', ['run', 'build'], { cwd: work, env });

const built = path.join(work, 'dist');
if (!fs.existsSync(path.join(built, 'index.html'))) {
  throw new Error('The official Deriv template build did not produce dist/index.html');
}
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.cpSync(built, path.join(root, 'dist'), { recursive: true });
console.log('Official Deriv Blockly bot builder built successfully.');
