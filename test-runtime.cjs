const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { applyRuntimePatches } = require('./runtime-patches.cjs');
const { applyEarlySettlement } = require('./early-settlement.cjs');

const work = path.join(os.tmpdir(), 'deriv-immediate-next-buy-test');
const commit = '850b1084de13240b5421802ffae4beef27440262';
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

fs.rmSync(work, { recursive: true, force: true });
run('git', ['clone', '--quiet', 'https://github.com/deriv-com/trading-bot-template.git', work], process.cwd());
run('git', ['checkout', '--quiet', commit], work);
applyRuntimePatches(work);
applyEarlySettlement(work);
fs.cpSync(path.join(__dirname, 'tests'), path.join(work, 'src/__runner_tests__'), { recursive: true });
run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts'], work);
run('npx', ['jest', 'src/__runner_tests__', '--runInBand', '--coverage=false'], work);
