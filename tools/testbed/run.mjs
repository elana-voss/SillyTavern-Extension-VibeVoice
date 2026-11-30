// One use of the extension in a test SillyTavern, driven in headless Chromium:
// copies the extension into the bed's third-party extensions folder, selects
// VibeVoice in the TTS settings and checks what the panel shows (connected,
// model, voices, Add voice open or why not); then per stage:
//   on      upload --audio as --name through the panel's file chooser; preview
//           --voice in ST's Available voices, press Reload, set a wrong
//           Server address and back; give the bed's first character --voice
//           and the second the uploaded one, narrate each one's last message;
//           then, the server's calls aborted, narrate again (the toast)
//   upload  only the upload, then a picture of the TTS settings
//   panel   only the picture of the TTS settings (e.g. under the 0.5B)
//   off     with the server stopped: the panel's status, and narrating the
//           second character's message (ST's own toast: no voice map without
//           a ready provider)
//   stops05  ST's seven stops during a render (stops.mjs)
//   voicemap05 every voice map assignment (voicemap.mjs)
//   settings05 each of ST's TTS settings on once, the texts sent checked (settings.mjs);
//              writes them to <shots>/settings-texts.json for hear.mjs
//   stream05 a reply streamed in by a language model, Narrate by paragraphs (when
//            streaming) on and off (stream.mjs; NANOGPT_API_KEY in the environment);
//            writes <shots>/stream-texts.json for hear.mjs
// Both in the two --voices (by default the 0.5B's Carter and Emma; under the
// 1.5B two of its WAV voices); --case <name> runs one of their cases alone.
// A page error thrown in the extension's code fails every stage.
// The bed and the VibeVoice server are started beforehand by the caller. The
// panel's address is set to --server (required) and the run stops if it differs;
// the page's requests to any other local server are aborted. The
// bed needs firstRun false in its user settings (else ST's welcome screen
// hides the characters) and two characters, which the run creates if absent.
// Writes every line to --out and prints the summary lines; exits 1 when the
// stage's check fails.
//
// The bed: a temporary copy of a SillyTavern install, built by copy-st.mjs.
// What the stages share is in bed.mjs; no stage imports another.
//
// Usage: USAGE below.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { STOPS } from './stops.mjs';
import { ASSIGNMENTS } from './voicemap.mjs';
import { SETTINGS } from './settings.mjs';
import { STREAMS } from './stream.mjs';
import { audible, writeTexts } from './bed.mjs';

const { values: a } = parseArgs({
    options: {
        stage: { type: 'string' }, bed: { type: 'string' }, pw: { type: 'string' }, shots: { type: 'string' },
        out: { type: 'string' }, st: { type: 'string', default: 'http://127.0.0.1:8001' },
        server: { type: 'string' }, audio: { type: 'string' },
        name: { type: 'string', default: 'Testbed Voice' }, voice: { type: 'string', default: 'VCTK-p284-man-Scottish' },
        serverlog: { type: 'string' }, voices: { type: 'string', default: 'en-Carter_man,en-Emma' }, case: { type: 'string' },
    },
});
const USAGE = `Usage: node tools/testbed/run.mjs --stage on|upload|panel|off|stops05|voicemap05|settings05|stream05 --bed <ST folder>
  --pw <folder whose node_modules holds playwright> --shots <folder>
  --server <the test's VibeVoice server; no default: 8095 may be the owner's own>
  [--out <log file>] [--st http://127.0.0.1:8001]
  [--audio <WAV, MP3 or other audio file>, on and upload need it] [--name <new voice name>] [--voice <built-in voice>]
  [--voices <first>,<second>: stops05, voicemap05 and settings05 (the first), default en-Carter_man,en-Emma]
  [--case <name>: one case of stops05 (${STOPS.map(c => c.name).join(' ')})
                  or voicemap05 (${ASSIGNMENTS.map(c => c.name).join(' ')})
                  or settings05 (${SETTINGS.map(c => c.name).join(' ')})
                  or stream05 (${STREAMS.map(c => c.name).join(' ')})]
  [--serverlog <the server's console log>: stops05 counts its 499 lines]`;
const CASES = { stops05: STOPS, voicemap05: ASSIGNMENTS, settings05: SETTINGS, stream05: STREAMS };
/** The stages whose texts hear.mjs takes, and their file in --shots. */
const TEXTS = { settings05: 'settings-texts.json', stream05: 'stream-texts.json' };
const STAGES = ['on', 'upload', 'panel', 'off', ...Object.keys(CASES)];
const VOICES = a.voices.split(',').map(v => v.trim());
const LONG = 'The road to the old mill runs along the river for three miles, past the orchards and the stone bridge. '
    + 'In the autumn the farmers bring their apples down that road in carts, and the children follow them, '
    + 'hoping for the ones that fall. By the time the carts reach the mill the sun is low, the water is dark, '
    + 'and the miller has lit the lamps in every window so the drivers can find the yard.';
const cases = (Object.hasOwn(CASES, a.stage) ? CASES[a.stage] : []).filter(c => !a.case || c.name === a.case);
if (!STAGES.includes(a.stage) || !a.server || !a.bed || !a.pw || !a.shots || (['on', 'upload'].includes(a.stage) && !a.audio)
    || VOICES.length !== 2 || VOICES.some(v => !v) || (a.case && cases.length === 0)) {
    console.error(USAGE);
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
// The run reaches no local server but the bed's ST and --server: the extension's default
// address (8095) may be the owner's own voice server. Each other one is aborted and logged.
const stHost = new URL(a.st).host;
await page.route(url => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)(:|$)/.test(url.host) && ![stHost, serverHost].includes(url.host),
    r => { log('BLOCKED', r.request().method(), r.request().url()); return r.abort('blockedbyclient'); });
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
/** settings05 and stream05: the texts each case sent. */
const records = [];
// Sizes from the finished request: the page has read the body by then, so
// response.body() is not available to the run.
let sent = 0;
const aborted = [];
/** Every POST /render as sent: its whole text and voice. */
const requests = [];
page.on('request', q => {
    if (q.method() !== 'POST' || !q.url().endsWith('/render')) return;
    sent++;
    const body = JSON.parse(q.postData() ?? '{}');
    requests.push({ text: String(body.text), voice: body.voice });
    log('RENDER SENT', (q.postData() ?? '').slice(0, 60));
});
page.on('requestfailed', q => {
    if (q.method() !== 'POST' || !q.url().endsWith('/render')) return;
    aborted.push(q.failure()?.errorText ?? '');
    log('RENDER FAILED', q.failure()?.errorText);
});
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
        renders.push({ status: r.status(), type, size: Number(size), ms: Math.round(q.timing().responseEnd) });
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
/** The voice map's select in the row labelled `label` (a character, [Default Voice], User or a multi-voice part). */
const voiceRow = label => page.locator('.tts_voicemap_block_char').filter({ has: page.locator(`span:text-is('${label}')`) }).locator('select');
/** ST's TTS checkboxes but Enabled: those in `on` checked, the rest not; ST rebuilds the map after a change. */
const SWITCHES = ['#tts_narrate_user', '#tts_auto_generation', '#tts_periodic_auto_generation', '#tts_narrate_by_paragraphs',
    '#tts_narrate_quoted', '#tts_narrate_dialogues', '#tts_narrate_translated_only', '#tts_skip_codeblocks', '#tts_skip_tags',
    '#tts_pass_asterisks', '#tts_multi_voice_enabled', '#tts_apply_regex'];
async function switches(on) {
    for (const id of SWITCHES) {
        if ((await page.locator(id).isChecked()) === on.includes(id)) continue;
        await page.locator(id).setChecked(on.includes(id));
        await page.waitForTimeout(2500);
    }
}
/** #tts_audio stopped and emptied, so a check sees only audio started after it. */
const silence = () => page.evaluate(() => { const el = document.getElementById('tts_audio'); if (el) { el.pause(); el.removeAttribute('src'); } });

try {
    await page.goto(`${a.st}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters?.length > 0, null, { timeout: 60000 });
    await page.waitForTimeout(2000);
    await closeDialogs();
    await ensureCharacters(['Seraphina', 'Mira']);

    await openTts();
    summary('ADDRESS', await page.inputValue('#vibevoice_tts_address'));
    summary('STATUS', await panelText('vibevoice_tts_status'));
    summary('ADD VOICE', await panelText('vibevoice_tts_add_note'), '| form hidden:', await page.locator('#vibevoice_tts_add_form').isHidden());
    await checkPanel();

    if (a.stage === 'on' || a.stage === 'upload') await uploadThroughPanel();
    if (a.stage === 'on') await useControls();
    if (a.stage === 'upload' || a.stage === 'panel') {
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
    } else if (CASES[a.stage]) {
        const bed = {
            page, check, summary, log, toasts, waitFor, renders, aborted, sent: () => sent, closeDialogs, openTts,
            addMessage, pushMessage, openChat, speak, voiceRow, silence, switches, VOICES, LONG, requests, reload,
            record: (name, sent) => records.push(...sent.map(r => ({ case: name, ...r }))),
            cancels: () => (a.serverlog ? (fs.readFileSync(a.serverlog, 'utf8').match(/ -> 499 /g) ?? []).length : null),
        };
        for (const c of cases) await c.run(bed);
        if (TEXTS[a.stage]) summary('TEXTS', writeTexts(a.shots, records, TEXTS[a.stage]));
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

/** The page loaded again (a run's own state gone), the TTS block open as openTts leaves it. */
async function reload() {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters?.length > 0, null, { timeout: 60000 });
    await page.waitForTimeout(2000);
    await closeDialogs();
    await openTts();
}

/** Extensions drawer and TTS block open, VibeVoice chosen, TTS on, auto generation off. */
async function openTts() {
    await page.click('#extensions-settings-button .drawer-toggle');
    const ttsHeader = page.locator('#tts_settings .inline-drawer-toggle').first();
    await ttsHeader.waitFor();
    if (!(await page.locator('#tts_provider').isVisible())) await ttsHeader.click();
    await page.selectOption('#tts_provider', 'VibeVoice');
    await page.locator('#vibevoice_tts_panel').waitFor();
    // The bed's saved address (else the extension's default) set to --server; the run refuses to go on otherwise.
    const want = a.server.replace(/\/+$/, '');
    if (await page.inputValue('#vibevoice_tts_address') !== want) {
        // The old address's answer erased, so the status read below is the new check's (a Connected line names no address).
        await page.evaluate(() => { document.getElementById('vibevoice_tts_status').textContent = ''; });
        await page.fill('#vibevoice_tts_address', want);
    }
    const address = await page.inputValue('#vibevoice_tts_address');
    if (address !== want) throw new Error(`the panel's Server address is ${address}, not --server ${want}`);
    if (!(await page.locator('#tts_enabled').isChecked())) await page.locator('#tts_enabled').check();
    // ST's auto generation speaks a chat's first message as it opens, in the voice
    // mapped before the run sets one: off, so each render is the narrate's own.
    if (await page.locator('#tts_auto_generation').isChecked()) await page.locator('#tts_auto_generation').uncheck();
    // The panel asks again only after a pause in typing: until then it shows the old address's
    // answer. Settled is an answer from --server: connected, or an error naming it.
    if (!(await statusFrom(want))) throw new Error(`the panel's status is not an answer from --server ${want}: ${await panelText('vibevoice_tts_status')}`);
}

/** The status settled (not Checking) and from `address`: connected, or an error that names it. */
function statusFrom(address, ms = 20000) {
    return page.waitForFunction(
        want => {
            const s = document.getElementById('vibevoice_tts_status')?.textContent ?? '';
            return s !== '' && !/Checking/.test(s) && (s.startsWith('Connected') || s.includes(want));
        }, address, { timeout: ms },
    ).then(() => true, () => false);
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
    check(rendered && audible(r) && r.voice === a.voice && shown.length === 0,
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

/**
 * Picks --audio through the panel's Choose button and uploads it as --name;
 * a file other than a WAV is first converted in the page ("Converting").
 */
async function uploadThroughPanel() {
    check(await page.locator('#vibevoice_tts_choose').isVisible(), 'Choose audio file button visible');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#vibevoice_tts_choose')]);
    await chooser.setFiles(a.audio);
    check(await panelText('vibevoice_tts_file_name') === path.basename(a.audio), `chosen file named: ${await panelText('vibevoice_tts_file_name')}`);
    await page.fill('#vibevoice_tts_name', a.name);
    // Every text the result shows, recorded in the page: a short clip converts faster than a read from here.
    await page.evaluate(() => {
        const el = document.getElementById('vibevoice_tts_upload_result');
        window.vibevoiceUploadTexts = [];
        new MutationObserver(() => window.vibevoiceUploadTexts.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await page.click('#vibevoice_tts_upload');
    await page.waitForFunction(() => !/Adding|Converting/.test(document.getElementById('vibevoice_tts_upload_result')?.textContent ?? 'Adding'), null, { timeout: 60000 });
    const texts = (await page.evaluate(() => window.vibevoiceUploadTexts)).map(t => t.split(' ')[0]);
    const busy = !/\.wav$/i.test(a.audio) ? ['Converting', 'Adding'] : ['Adding'];
    check(busy.every((t, i) => texts[i] === t), `busy texts: ${texts.join(', ')}`);
    const result = await panelText('vibevoice_tts_upload_result');
    check(result.startsWith('Added'), `upload: ${result}`);
    await page.waitForTimeout(1500);
    summary('STATUS', await panelText('vibevoice_tts_status'));
}

/** Opens the character's chat and adds a message of the character's with the text. */
async function addMessage(charName, text) {
    await openChat(charName);
    await pushMessage(text);
}

/**
 * Adds a message to the open chat and saves it: the persona's (`user`), the
 * named member's (`as`, in a group), else the chat character's; `swipes` are
 * earlier swipes, the text the one shown; `extra` the message's extra (display_text).
 */
async function pushMessage(text, { user = false, as = null, swipes = [], extra = {} } = {}) {
    await page.evaluate(async ([x, u, who, earlier, more]) => {
        const c = SillyTavern.getContext();
        const m = { name: u ? c.name1 : (who ?? c.name2), is_user: u, is_system: false, send_date: Date.now(), mes: x, extra: more };
        if (who) m.original_avatar = c.characters.find(ch => ch.name === who).avatar;
        if (earlier.length) Object.assign(m, { swipes: [...earlier, x], swipe_id: earlier.length, swipe_info: [...earlier, x].map(() => ({})) });
        c.chat.push(m);
        c.addOneMessage(m);
        await c.saveChat();
    }, [text, user, as, swipes, extra]);
    await page.waitForTimeout(1000);
}

/** Opens the character's chat and, with a voice, sets it in the voice map; returns the map's select. */
async function openChat(charName, voice) {
    await page.evaluate(async n => {
        const c = SillyTavern.getContext();
        await c.selectCharacterById(c.characters.findIndex(x => x.name === n));
    }, charName);
    // name2 changes before ST redraws #chat: wait for the chat drawn, its last message the character's or
    // the persona's (a persona's message may end it).
    await page.waitForFunction(n => {
        const c = SillyTavern.getContext();
        const shown = [...document.querySelectorAll('#chat .mes')];
        const name = shown.at(-1)?.querySelector('.name_text')?.textContent.trim();
        return c.name2 === n && shown.length === c.chat.length && name === c.chat.at(-1)?.name;
    }, charName, { timeout: 20000 });
    // ST rebuilds the voice map on a chat change: wait for the character's own row.
    // With the server stopped ST builds no map (checkReady fails): no row to wait for.
    const select = voiceRow(charName);
    if (voice) await select.waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500);
    log('VOICE OPTIONS', (await select.locator('option').allInnerTexts().catch(() => [])).join('|'));
    if (voice) await select.selectOption(voice);
    log('SELECTED', charName, voice);
    await page.waitForTimeout(500);
    return select;
}

/** Opens the character's chat, sets its voice (null: leaves it), narrates its last message. */
async function speak(charName, voice) {
    await openChat(charName, voice);
    const said = await page.evaluate(() => [...document.querySelectorAll('#chat .mes')].pop().querySelector('.mes_text').textContent.trim());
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
        check(played && fresh.length > 0 && fresh.every(r => audible(r)
            && r.voice === voice && said.startsWith(r.text.slice(0, 20))), `${charName} spoke with ${voice}`);
    } else {
        // Off from the page load, ST builds no voice map and its own toast says so
        // before the extension is called; the panel's status names the server.
        const told = a.stage === 'off' ? /VibeVoice server|not in voicemap/ : /VibeVoice server/;
        check(fresh.every(r => r.status !== 200) && shown.some(t => told.test(t)),
            `server stopped: ${charName} not spoken, the user told ${JSON.stringify(shown)}`);
    }
}
