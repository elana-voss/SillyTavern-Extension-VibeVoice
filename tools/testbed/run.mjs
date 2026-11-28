// One use of the extension in a test SillyTavern, driven in headless Chromium:
// copies the extension into the bed's third-party extensions folder, selects
// VibeVoice in the TTS settings and checks what the panel shows (connected,
// model, voices, Add voice open or why not); then per stage:
//   on      upload --wav as --name through the panel's file chooser; preview
//           --voice in ST's Available voices, press Reload, set a wrong
//           Server address and back; give the bed's first character --voice
//           and the second the uploaded one, narrate each one's last message;
//           then, the server's calls aborted, narrate again (the toast)
//   upload  only the upload, then a picture of the TTS settings
//   panel   only the picture of the TTS settings (e.g. under the 0.5B)
//   off     with the server stopped: the panel's status, and narrating the
//           second character's message (ST's own toast: no voice map without
//           a ready provider)
// A page error thrown in the extension's code fails every stage.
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
let failed = false;
const check = (ok, text) => { if (!ok) failed = true; summary(ok ? 'OK  ' : 'FAIL', text); };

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
// A page error thrown in the extension's own code fails the run.
page.on('pageerror', e => {
    log('PAGEERROR', e.message);
    if ((e.stack ?? '').includes('SillyTavern-Extension-VibeVoice')) check(false, `page error in the extension: ${e.message}`);
});
// Every toast as it appears: toastr removes one after a few seconds.
await page.addInitScript(() => {
    window.__toasts = [];
    // The first toast's container and the toast arrive in one batch: each counted once.
    const seen = new WeakSet();
    new MutationObserver(records => {
        for (const r of records) {
            for (const n of r.addedNodes) {
                if (!(n instanceof Element)) continue;
                for (const t of n.matches('.toast') ? [n] : n.querySelectorAll('.toast')) {
                    if (seen.has(t)) continue;
                    seen.add(t);
                    window.__toasts.push(t.textContent.replace(/\s+/g, ' ').trim());
                }
            }
        }
    }).observe(document, { childList: true, subtree: true });
});
let statusCalls = 0;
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
    if (route === 'GET /status') statusCalls++;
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

const panelText = id => page.locator(`#${id}`).innerText();
/** The toasts shown since the last call. */
const toasts = () => page.evaluate(() => window.__toasts.splice(0));
const statusIs = (re, ms = 20000) => page.waitForFunction(
    source => new RegExp(source).test(document.getElementById('vibevoice_tts_status')?.textContent ?? ''), re.source, { timeout: ms },
).then(() => true, () => false);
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
    await checkPanel();

    if (a.stage === 'on' || a.stage === 'upload') await uploadThroughPanel();
    if (a.stage === 'on') await useControls();
    if (a.stage !== 'on' && a.stage !== 'off') {
        await page.locator('#tts_settings').screenshot({ path: path.join(a.shots, `panel-${a.stage}.png`) });
    }
    if (a.stage === 'on') {
        await speak('Seraphina', a.voice);
        await speak('Mira', a.name);
        // The server gone mid-session, its voice map built: the browser's calls to it fail.
        await page.route(`${a.server}/**`, r => r.abort('connectionrefused'));
        await speak('Mira', null);
        await page.unroute(`${a.server}/**`);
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

/** What the panel tells the user: not reached (off), or the model, its voices and whether Add voice is open. */
async function checkPanel() {
    const status = await panelText('vibevoice_tts_status');
    const note = await panelText('vibevoice_tts_add_note');
    const formHidden = await page.locator('#vibevoice_tts_add_form').isHidden();
    if (a.stage === 'off') {
        check(status.startsWith('Not connected. Could not reach the VibeVoice server') && /Connect to the server/.test(note) && formHidden,
            'panel: the server is not reached, Add voice says to connect, its form hidden');
        return;
    }
    const m = /^Connected: model (0\.5B|1\.5B), (\d+) voices?$/.exec(status);
    check(m && (m[1] === '1.5B' ? !formHidden : formHidden && m[2] === '2' && /needs the 1\.5B/.test(note)),
        `panel: ${status}; Add voice ${formHidden ? `hidden: ${note}` : 'open'}`);
}

/** Preview in ST's Available voices, its Reload button and an edit of the Server address, each with what the panel shows. */
async function useControls() {
    const before = renders.length;
    await toasts();
    await page.click('#tts_voices');
    const entry = page.locator('.voice_preview').filter({ has: page.locator(`b.voice_name:text-is("${a.voice}")`) });
    await entry.locator('i.fa-play').click();
    const rendered = await waitFor(() => renders.length > before, 180000);
    const shown = await toasts();
    const r = renders[before];
    check(rendered && r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44 && r.voice === a.voice && shown.length === 0,
        `preview of ${a.voice}: ${JSON.stringify(r ?? null)} toasts=${JSON.stringify(shown)}`);
    await closeDialogs();
    // Escape closes the Extensions drawer too, animated: Reload still counts as
    // visible while it closes, so wait for the animation to end first.
    await page.waitForTimeout(1500);
    if (!(await page.locator('#tts_refresh').isVisible())) await page.click('#extensions-settings-button .drawer-toggle');
    await page.locator('#tts_refresh').waitFor({ state: 'visible' });

    const calls = statusCalls;
    await page.click('#tts_refresh');
    const reloaded = await waitFor(() => statusCalls > calls, 20000) && await statusIs(/^Connected: model/);
    check(reloaded, `Reload asks the server again: ${await panelText('vibevoice_tts_status')}`);

    await page.fill('#vibevoice_tts_address', 'http://127.0.0.1:1');
    check(await statusIs(/^Not connected\. Could not reach the VibeVoice server at http:\/\/127\.0\.0\.1:1\./),
        `wrong address: ${await panelText('vibevoice_tts_status')}`);
    await page.fill('#vibevoice_tts_address', a.server);
    check(await statusIs(/^Connected: model 1\.5B/), `address set back: ${await panelText('vibevoice_tts_status')}`);
}

/** Polls a condition of the run's own state. */
async function waitFor(condition, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(250)) {
        if (condition()) return true;
    }
    return condition();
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
    // With the server stopped ST builds no map (checkReady fails): no row to wait for.
    const select = page.locator('.tts_voicemap_block_char').filter({ has: page.locator(`span:text-is("${charName}")`) }).locator('select');
    if (voice) await select.waitFor({ timeout: 20000 });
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
    // With the server stopped (no voice set) the wait is for the toast that tells the user.
    const played = voice ? await page.waitForFunction(
        () => { const el = document.getElementById('tts_audio'); return el && el.src.startsWith('data:audio/') && el.currentTime > 0.5; },
        null, { timeout: 180000 },
    ).then(() => true, () => false) : false;
    if (!voice) await page.waitForFunction(() => window.__toasts.length > 0, null, { timeout: 20000 }).catch(() => { /* checked below: no toast */ });
    const shown = await toasts();
    const fresh = renders.slice(before);
    const audio = await page.evaluate(() => { const el = document.getElementById('tts_audio'); return el ? `${el.src.slice(0, 16)} at ${el.currentTime.toFixed(1)} s` : 'none'; });
    summary('SPOKE', charName, `voice=${voice ?? '(as mapped)'}`, `renders=${JSON.stringify(fresh)}`, `audio=${audio}`, `toasts=${JSON.stringify(shown)}`);
    // Its own line, in the voice set: a render of another text or voice fails the check.
    if (voice) {
        check(played && fresh.length > 0 && fresh.every(r => r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44
            && r.voice === voice && said.startsWith(r.text.slice(0, 20))), `${charName} spoke with ${voice}`);
    } else {
        // Off from the page load, ST builds no voice map and its own toast says so
        // before the extension is called; the panel's status names the server.
        const told = a.stage === 'off' ? /VibeVoice server|not in voicemap/ : /VibeVoice server/;
        check(fresh.every(r => r.status !== 200) && shown.some(t => told.test(t)),
            `server stopped: ${charName} not spoken, the user told ${JSON.stringify(shown)}`);
    }
}
