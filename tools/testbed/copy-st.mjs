// Builds a temporary SillyTavern for run.mjs, without touching the source
// install: a git clone of it (its history and tracked files only: no data,
// no config, no globally installed extensions), its node_modules copied
// (read only on the source side), its own config.yaml from the clone's
// default (--port, no browser opened at start) and an empty data folder
// whose user settings have firstRun false (else ST's welcome screen hides
// the characters). run.mjs copies the extension in before every run and
// creates the characters it needs. Refuses a --bed that exists.
//
// Usage: node tools/testbed/copy-st.mjs --st <SillyTavern folder> --bed <new folder> [--port 8001]
// Then: node server.js in --bed (its own data), and remove --bed afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { st: { type: 'string' }, bed: { type: 'string' }, port: { type: 'string', default: '8001' } } });
if (!a.st || !a.bed || !/^\d+$/.test(a.port)) {
    console.error('Usage: node tools/testbed/copy-st.mjs --st <SillyTavern folder> --bed <new folder> [--port 8001]');
    process.exit(2);
}
const source = path.resolve(a.st);
const bed = path.resolve(a.bed);
if (fs.existsSync(bed)) {
    console.error(`${bed} exists: remove it first or choose another folder`);
    process.exit(1);
}

execFileSync('git', ['clone', '--quiet', pathToFileURL(source).href, bed], { stdio: 'inherit' });
fs.cpSync(path.join(source, 'node_modules'), path.join(bed, 'node_modules'), { recursive: true });

const defaults = fs.readFileSync(path.join(bed, 'default', 'config.yaml'), 'utf8');
const config = defaults
    .replace(/^port: \d+$/m, `port: ${a.port}`)
    .replace(/^(browserLaunch:\r?\n(?:\s+#.*\r?\n)*\s+enabled:) true$/m, '$1 false');
if (!config.includes(`port: ${a.port}`) || !/^browserLaunch:\r?\n(?:\s+#.*\r?\n)*\s+enabled: false$/m.test(config)) {
    console.error('default/config.yaml has changed its port or browserLaunch lines: config.yaml not written');
    process.exit(1);
}
fs.writeFileSync(path.join(bed, 'config.yaml'), config);

const user = path.join(bed, 'data', 'default-user');
fs.mkdirSync(user, { recursive: true });
const settings = JSON.parse(fs.readFileSync(path.join(bed, 'default', 'content', 'settings.json'), 'utf8'));
settings.firstRun = false;
fs.writeFileSync(path.join(user, 'settings.json'), JSON.stringify(settings, null, 4));
console.log(`${bed}: SillyTavern on port ${a.port}, empty data, no browser at start`);
