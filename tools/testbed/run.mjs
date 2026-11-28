// One use of the extension in a test SillyTavern, driven in headless Chromium:
// copies the extension into the bed's third-party extensions folder, selects
// VibeVoice in the TTS settings and records what the panel shows; then per
// stage:
//   on      upload --wav as --name through the panel's file chooser, give the
//           bed's first character a built-in voice (--voice) and the second
//           the uploaded one, narrate each one's last message
//   upload  only the upload, then a picture of the TTS settings
//   panel   only the picture of the TTS settings (e.g. under the 0.5B)
//   off     with the server stopped: narrate the second character's message
// The bed and the VibeVoice server are started beforehand by the caller. The
// bed needs firstRun false in its user settings (else ST's welcome screen
// hides the characters) and two characters, which the run creates if absent.
// Writes every line to --out and prints the summary lines; exits 1 when the
// stage's check fails.
//
// Usage: node tools/testbed/run.mjs --stage on|upload|panel|off --bed <ST folder>
//   --pw <folder whose node_modules holds playwright> --shots <folder>
//   [--out <log file>] [--st http://127.0.0.1:8001] [--server http://127.0.0.1:8095]
//   [--wav <file>] [--name <new voice name>] [--voice <built-in voice>]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({
    options: {
        stage: { type: 'string' }, bed: { type: 'string' }, pw: { type: 'string' }, shots: { type: 'string' },
        out: { type: 'string' }, st: { type: 'string', default: 'http://127.0.0.1:8001' },
        server: { type: 'string', default: 'http://127.0.0.1:8095' }, wav: { type: 'string' },
        name: { type: 'string', default: 'Testbed Voice' }, voice: { type: 'string', default: 'VCTK-p226-man' },
    },
});
const STAGES = ['on', 'upload', 'panel', 'off'];
if (!STAGES.includes(a.stage) || !a.bed || !a.pw || !a.shots || (['on', 'upload'].includes(a.stage) && !a.wav)) {
    console.error('Usage: node tools/testbed/run.mjs --stage on|upload|panel|off --bed <ST folder> --pw <playwright folder> --shots <folder> [--wav <file> for on/upload] [--name ...] [--out ...]');
    process.exit(2);
}
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = a.out ?? path.join(a.shots, `${a.stage}.log`);
fs.mkdirSync(a.shots, { recursive: true });
const lines = [];
const t0 = Date.now();
const log = (...parts) => lines.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${parts.join(' ')}`);
const summary = (...parts) => { log(...parts); console.log(parts.join(' ')); };

// The extension as ST loads a third-party one.
const target = path.join(a.bed, 'public', 'scripts', 'extensions', 'third-party', 'SillyTavern-Extension-VibeVoice');
fs.mkdirSync(target, { recursive: true });
for (const item of ['index.js', 'manifest.json', 'style.css', 'src']) {
    fs.cpSync(path.join(repo, item), path.join(target, item), { recursive: true });
}

// A Playwright folder may keep its browsers beside it, in ms/.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(a.pw, 'ms'))) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(a.pw, 'ms');
}
const { chromium } = createRequire(path.join(a.pw, 'package.json'))('playwright');
const serverHost = new URL(a.server).host;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', e => log('PAGEERROR', e.message));
page.on('console', m => { if (m.type() === 'error') log('CONSOLE', m.text().slice(0, 200)); });
const renders = [];
// Sizes from the finished request: the page has read the body by then, so
// response.body() is not available to the run.
page.on('request', q => { if (q.method() === 'POST' && q.url().endsWith('/render')) log('RENDER SENT', (q.postData() ?? '').slice(0, 60)); });
page.on('requestfinished', async q => {
    if (new URL(q.url()).host !== serverHost) return;
    const r = await q.response();
    if (!r) return;
    const type = r.headers()['content-type'] ?? '';
    const route = `${q.method()} ${new URL(q.url()).pathname}`;
    let size = '';
    if (route === 'POST /render') {
        size = String((await q.sizes()).responseBodySize);
        renders.push({ status: r.status(), type, size: Number(size) });
        const sent = JSON.parse(q.postData() ?? '{}');
        renders[renders.length - 1].voice = sent.voice;
        renders[renders.length - 1].text = String(sent.text).slice(0, 40);
    }
    log('HTTP', route, r.status(), type, size);
});

let failed = false;
const check = (ok, text) => { if (!ok) failed = true; summary(ok ? 'OK  ' : 'FAIL', text); };
const panelText = id => page.locator(`#${id}`).innerText();
const toasts = async () => (await page.locator('#toast-container .toast').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
const closeDialogs = async () => { for (let i = 0; i < 3; i++) await page.keyboard.press('Escape'); };

try {
    await page.goto(`${a.st}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters?.length > 0, null, { timeout: 60000 });
    await page.waitForTimeout(2000);
    await closeDialogs();
    await ensureCharacters(['Seraphina', 'Mira']);

    // Extensions drawer, TTS block open, VibeVoice chosen, TTS on.
    await page.click('#extensions-settings-button .drawer-toggle');
    const ttsHeader = page.locator('#tts_settings .inline-drawer-toggle').first();
    await ttsHeader.waitFor();
    if (!(await page.locator('#tts_provider').isVisible())) await ttsHeader.click();
    await page.selectOption('#tts_provider', 'VibeVoice');
    await page.locator('#vibevoice_tts_panel').waitFor();
    if (!(await page.locator('#tts_enabled').isChecked())) await page.locator('#tts_enabled').check();
    // ST's auto generation speaks a chat's first message as it opens, in the voice
    // mapped before the run sets one: off, so each render is the narrate's own.
    if (await page.locator('#tts_auto_generation').isChecked()) await page.locator('#tts_auto_generation').uncheck();
    await page.waitForFunction(() => !/Checking/.test(document.getElementById('vibevoice_tts_status')?.textContent ?? 'Checking'), null, { timeout: 20000 });
    summary('ADDRESS', await page.inputValue('#vibevoice_tts_address'));
    summary('STATUS', await panelText('vibevoice_tts_status'));
    summary('ADD VOICE', await panelText('vibevoice_tts_add_note'), '| form hidden:', await page.locator('#vibevoice_tts_add_form').isHidden());

    if (a.stage === 'on' || a.stage === 'upload') await uploadThroughPanel();
    if (a.stage !== 'on' && a.stage !== 'off') {
        await page.locator('#tts_settings').screenshot({ path: path.join(a.shots, `panel-${a.stage}.png`) });
    }
    if (a.stage === 'on') {
        await speak('Seraphina', a.voice);
        await speak('Mira', a.name);
    } else if (a.stage === 'off') {
        await speak('Mira', null);
        summary('STATUS', await panelText('vibevoice_tts_status'));
    }
} catch (error) {
    failed = true;
    summary('ERROR', String(error?.message ?? error).split('\n')[0]);
    await page.screenshot({ path: path.join(a.shots, `fail-${a.stage}.png`) }).catch(() => { /* the error above is the one reported */ });
} finally {
    await browser.close();
    fs.writeFileSync(out, lines.join('\n') + '\n');
    console.log(`log: ${out}`);
    process.exit(failed ? 1 : 0);
}

/** Creates the named characters the bed lacks, through ST's own API. */
async function ensureCharacters(wanted) {
    const have = await page.evaluate(() => SillyTavern.getContext().characters.map(c => c.name));
    const missing = wanted.filter(n => !have.includes(n));
    if (missing.length === 0) return;
    await page.evaluate(async names => {
        for (const name of names) {
            const fd = new FormData();
            fd.append('ch_name', name);
            fd.append('first_mes', 'Good evening. The lanterns are lit and the tea is warm.');
            for (const k of ['description', 'personality', 'scenario', 'mes_example', 'creator_notes', 'system_prompt', 'post_history_instructions', 'tags', 'creator', 'character_version']) fd.append(k, '');
            fd.append('talkativeness', '0.5'); fd.append('fav', 'false'); fd.append('extensions', '{}');
            const headers = SillyTavern.getContext().getRequestHeaders();
            delete headers['Content-Type'];
            const r = await fetch('/api/characters/create', { method: 'POST', headers, body: fd });
            if (!r.ok) throw new Error(`creating ${name}: HTTP ${r.status}`);
        }
    }, missing);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(n => n.every(x => SillyTavern.getContext().characters.some(c => c.name === x)), missing, { timeout: 60000 });
    await page.waitForTimeout(2000);
    await closeDialogs();
}

/** Picks the WAV through the panel's Choose button and uploads it as --name. */
async function uploadThroughPanel() {
    check(await page.locator('#vibevoice_tts_choose').isVisible(), 'Choose WAV file button visible');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#vibevoice_tts_choose')]);
    await chooser.setFiles(a.wav);
    check(await panelText('vibevoice_tts_file_name') === path.basename(a.wav), `chosen file named: ${await panelText('vibevoice_tts_file_name')}`);
    await page.fill('#vibevoice_tts_name', a.name);
    await page.click('#vibevoice_tts_upload');
    await page.waitForFunction(() => !/Adding/.test(document.getElementById('vibevoice_tts_upload_result')?.textContent ?? 'Adding'), null, { timeout: 60000 });
    const result = await panelText('vibevoice_tts_upload_result');
    check(result.startsWith('Added'), `upload: ${result}`);
    await page.waitForTimeout(1500);
    summary('STATUS', await panelText('vibevoice_tts_status'));
}

/** Opens the character's chat, sets its voice (null: leaves it), narrates its last message. */
async function speak(charName, voice) {
    await page.evaluate(async n => {
        const c = SillyTavern.getContext();
        await c.selectCharacterById(c.characters.findIndex(x => x.name === n));
    }, charName);
    // name2 changes before ST redraws #chat: wait for the character's own last message.
    await page.waitForFunction(n => {
        const last = [...document.querySelectorAll('#chat .mes')].pop();
        return SillyTavern.getContext().name2 === n && last?.querySelector('.name_text')?.textContent.trim() === n;
    }, charName, { timeout: 20000 });
    // ST rebuilds the voice map on a chat change: wait for the character's own row.
    const select = page.locator('.tts_voicemap_block_char').filter({ has: page.locator(`span:text-is("${charName}")`) }).locator('select');
    await select.waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500);
    const said = await page.evaluate(() => [...document.querySelectorAll('#chat .mes')].pop().querySelector('.mes_text').textContent.trim());
    log('VOICE OPTIONS', (await select.locator('option').allInnerTexts().catch(() => [])).join('|'));
    if (voice) await select.selectOption(voice);
    log('SELECTED', charName, voice);
    await page.waitForTimeout(500);
    const before = renders.length;
    log('NARRATE', charName);
    // The narrate button shows on hover, which the open drawer covers.
    await page.evaluate(() => [...document.querySelectorAll('#chat .mes')].pop().querySelector('.mes_narrate').click());
    // ST plays TTS from a data: URL in #tts_audio.
    const played = await page.waitForFunction(
        () => { const el = document.getElementById('tts_audio'); return el && el.src.startsWith('data:audio/') && el.currentTime > 0.5; },
        null, { timeout: voice ? 180000 : 20000 },
    ).then(() => true, () => false);
    const fresh = renders.slice(before);
    const audio = await page.evaluate(() => { const el = document.getElementById('tts_audio'); return el ? `${el.src.slice(0, 16)} at ${el.currentTime.toFixed(1)} s` : 'none'; });
    summary('SPOKE', charName, `voice=${voice ?? '(as mapped)'}`, `renders=${JSON.stringify(fresh)}`, `audio=${audio}`, `toasts=${JSON.stringify(await toasts())}`);
    // Its own line, in the voice set: a render of another text or voice fails the check.
    if (voice) {
        check(played && fresh.length > 0 && fresh.every(r => r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44
            && r.voice === voice && said.startsWith(r.text.slice(0, 20))), `${charName} spoke with ${voice}`);
    }
}
