// Stage voicemap05 of run.mjs: every assignment ST's TTS voice map offers,
// run.mjs's two --voices alternated so each case is heard in the voice it should
// have (the voice read from each /render request): the [Default Voice] row
// (/speak as "SillyTavern System", ST tts index.js onNarrateText); a
// character set to [Default Voice] (falls back to it); each character, in a
// one-to-one and a group chat; the user persona (Narrate user messages on);
// under multi-voice each "Quotes" (straight and «» quotes), "*Text inside
// asterisks*" (Pass Asterisks on) and "Other text" row, a character's and the
// persona's, each row once alone in its voice; "disabled" on a character and
// on [Default Voice] (ST's info toast, no render); /speak with a character
// not in the chat (ST's toast "not in voicemap": ST restores the chat's map
// before its queue reads it, an ST fault) and with a name in no map (ST's
// toast). Each case sets up its own chat, switches, message and rows, so
// run.mjs's --case runs it alone. `t` is run.mjs's bed: its page, records and helpers.

const DEFAULT = '[Default Voice]';
const DISABLED = 'disabled';
const GROUP = 'Testbed Group';
const LINE = 'Mira speaks this line for the voice map.';
const MIXED = '"Straight quotes open it," she said. *She lifts the lantern.* «Guillemets close it.»';
const USER_LINE = '"Persona quotes first," I answer, and wait.';

const NARRATE_USER = '#tts_narrate_user';
const MULTI = ['#tts_multi_voice_enabled', '#tts_pass_asterisks'];
const PARTS = ['Mira ("Quotes")', 'Mira (*Text inside asterisks*)', 'Mira (Other text)'];

/**
 * A case: `prepare` names the chat (Mira's unless named), the switches on (the
 * rest off), the message added (`user`: the persona's) and the rows, each a
 * function of the two voices [a, b]; `first` (rows in another chat set before
 * it, the switches off), then `hear` with the act and what is wanted.
 */
const assignment = (name, label, prep, act, want) => ({
    name,
    async run(t) {
        const [a, b] = t.VOICES;
        const { chat = 'Mira', on = [], message = null, user = false, rows = () => ({}), first = null } = prep;
        if (first) {
            await t.openChat(first.chat);
            await t.switches([]);
            await setRows(t, first.rows(a, b));
        }
        await t.openChat(chat);
        await t.switches(on);
        if (message) await t.pushMessage(message, { user });
        await setRows(t, rows(a, b));
        await hear(t, typeof label === 'function' ? label(a, b) : label, act, typeof want === 'function' ? want(a, b) : want);
    },
});

/** A multi-voice case: `alone` in the first voice, the other two parts in the second. Under Multi-voice ST's
 * map has no plain character row, only [Default Voice] and the part rows (tts index.js getCharacters). */
const multiPart = (name, alone) => assignment(name, a => `multi-voice, ${alone} in ${a}`,
    { on: MULTI, message: MIXED, rows: (a, b) => ({ [DEFAULT]: a, ...Object.fromEntries(PARTS.map(r => [r, r === alone ? a : b])) }) }, narrateLast,
    (a, b) => {
        const v = r => (r === alone ? a : b);
        return [['Straight quotes', v(PARTS[0])], ['she said', v(PARTS[2])], ['She lifts', v(PARTS[1])], ['Guillemets', v(PARTS[0])]];
    });

/** Every case, in the order a full run takes them. */
export const ASSIGNMENTS = [
    assignment('default', '[Default Voice] (/speak as SillyTavern System)', { rows: (a, b) => ({ [DEFAULT]: b, Mira: a }) },
        speakAs('SillyTavern System', 'The system speaks in the default voice.'), (a, b) => [['The system', b]]),
    assignment('fallback', 'Mira on [Default Voice] falls back to it', { message: LINE, rows: a => ({ [DEFAULT]: a, Mira: DEFAULT }) },
        narrateLast, a => [['Mira speaks', a]]),
    assignment('own', 'Mira in her own voice', { message: LINE, rows: (a, b) => ({ [DEFAULT]: a, Mira: b }) },
        narrateLast, (a, b) => [['Mira speaks', b]]),
    assignment('seraphina', 'Seraphina in her own voice', { chat: 'Seraphina', rows: a => ({ Seraphina: a }) }, narrateLast, a => [['', a]]),
    // ST's fault, not the extension's: onNarrateText (tts index.js:181-206) loads the unrestricted map, queues
    // the job and restores the chat's map at once (initVoiceMap(false)); the queued part is read on the next
    // 1 s worker tick (processTtsQueue :636), when a provider that answers within the second has had the map
    // restored: ST's own toast, no render. Seraphina's own row is set first (in her chat: Mira's map has no
    // row for her), so the outcome rests neither on an earlier case nor on [Default Voice].
    assignment('speak-absent', '/speak voice=Seraphina from Mira\'s chat (not in it; ST\'s fault: its toast)',
        { first: { chat: 'Seraphina', rows: a => ({ Seraphina: a }) } },
        speakAs('Seraphina', 'Seraphina is not in this chat.'), /Seraphina not in voicemap/),
    assignment('speak-unknown', '/speak voice=a name in no map', {}, speakAs('Nobody Here', 'No one has this name.'), /Specified voice for Nobody Here was not found/),
    assignment('persona', 'the user persona (Narrate user messages on)',
        { on: [NARRATE_USER], message: 'The persona speaks this line.', user: true, rows: (a, b) => ({ User: a, Mira: b }) },
        narrateLast, a => [['The persona', a]]),
    assignment('disabled', 'Mira disabled', { message: LINE, rows: () => ({ Mira: DISABLED }) }, narrateLast, /TTS voice for Mira is disabled/),
    assignment('default-disabled', '[Default Voice] disabled, Mira on it', { message: LINE, rows: () => ({ [DEFAULT]: DISABLED, Mira: DEFAULT }) },
        narrateLast, /TTS voice for Mira is disabled/),
    multiPart('multi-quotes', PARTS[0]),
    multiPart('multi-asterisks', PARTS[1]),
    multiPart('multi-other', PARTS[2]),
    // The owner's report: ST joins the quotes with its separator " ... "; Multi-voice sends that alone as Other text.
    // Only the two quotes are rendered, in the Quotes voice; a render of " ... " (no letter or digit) fails the case.
    assignment('quotes-gap', (a, b) => `Only narrate quotes + multi-voice, Quotes in ${a}, Other text in ${b}: no render of the separator`,
        { on: [...MULTI, '#tts_narrate_quoted'], message: '"Hello there." She smiles. "Come in."',
            rows: (a, b) => ({ [DEFAULT]: a, 'Mira ("Quotes")': a, 'Mira (*Text inside asterisks*)': a, 'Mira (Other text)': b }) },
        narrateLast, a => [['Hello there', a], ['Come in', a]]),
    assignment('multi-persona', (a, b) => `multi-voice, the persona's Quotes in ${b}, Other text in ${a}`,
        { on: [NARRATE_USER, ...MULTI], message: USER_LINE, user: true, rows: (a, b) => ({ [DEFAULT]: a, 'User ("Quotes")': b, 'User (Other text)': a }) },
        narrateLast, (a, b) => [['Persona quotes', b], ['I answer', a]]),
    { name: 'group', run: t => group(t) },
];

/** A group chat of both characters, each in the voice opposite to the one-to-one cases. */
async function group(t) {
    const { page } = t;
    await page.evaluate(async name => {
        const c = SillyTavern.getContext();
        if (c.groups.some(g => g.name === name)) return;
        const members = ['Seraphina', 'Mira'].map(n => c.characters.find(x => x.name === n).avatar);
        const r = await fetch('/api/groups/create', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ name, members }) });
        if (!r.ok) throw new Error(`creating the group: HTTP ${r.status}`);
    }, GROUP);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(n => SillyTavern.getContext().groups?.some(g => g.name === n), GROUP, { timeout: 60000 });
    await page.waitForTimeout(2000);
    await t.closeDialogs();
    await t.openTts();
    // ST's /go opens the group as a click in its list does (openGroupById);
    // the context's openGroupChat needs a chat id and leaves the group unselected.
    await page.evaluate(n => SillyTavern.getContext().executeSlashCommandsWithOptions(`/go ${n}`), GROUP);
    await page.waitForFunction(n => {
        const c = SillyTavern.getContext();
        return c.groupId && c.groupId === c.groups.find(g => g.name === n)?.id && c.getCurrentChatId();
    }, GROUP, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await t.switches([]);
    await t.pushMessage('Seraphina speaks in the group.', { as: 'Seraphina' });
    await t.pushMessage('Mira answers in the group.', { as: 'Mira' });
    await page.waitForTimeout(1500);
    const [a, b] = t.VOICES;
    await setRows(t, { Seraphina: b, Mira: a });
    const narrate = at => () => page.evaluate(i => [...document.querySelectorAll('#chat .mes')].at(i).querySelector('.mes_narrate').click(), at);
    await hear(t, 'group: Seraphina', narrate(-2), [['Seraphina speaks', b]]);
    await hear(t, 'group: Mira', narrate(-1), [['Mira answers', a]]);
}

/** Sets voice map rows by their label; waits for each row (ST rebuilds the map on a chat or setting change). */
async function setRows(t, rows) {
    for (const [label, voice] of Object.entries(rows)) {
        const select = t.voiceRow(label);
        await select.waitFor({ timeout: 20000 });
        await select.selectOption(voice);
    }
    await t.page.waitForTimeout(500);
}

function narrateLast(t) { return t.narrateLast(); }

function speakAs(name, text) {
    return t => t.page.evaluate(([n, x]) => SillyTavern.getContext().executeSlashCommandsWithOptions(`/speak voice="${n}" ${x}`), [name, text]);
}

/**
 * `act` narrates; `want` is either [[start of a part's text, voice], ...] (each
 * part one 200 render with audio in its voice, then played) or the regex of
 * ST's toast (and no render).
 */
async function hear(t, label, act, want) {
    const { page } = t;
    await t.silence();
    await t.toasts();
    const [before, sentBefore] = [t.renders.length, t.sent()];
    await act(t);
    if (want instanceof RegExp) {
        await page.waitForFunction(() => window.__toasts.length > 0, null, { timeout: 15000 }).catch(() => { /* checked below: no toast */ });
        await page.waitForTimeout(3000);
        const shown = await t.toasts();
        t.check(t.sent() === sentBefore && shown.some(s => want.test(s)), `${label}: no render, toast ${JSON.stringify(shown)}`);
        return;
    }
    const done = await t.waitFor(() => t.renders.length - before >= want.length && t.sent() === t.renders.length + t.aborted.length, 120000);
    const played = await page.waitForFunction(() => { const el = document.getElementById('tts_audio'); return el?.src.startsWith('data:audio/') && el.currentTime > 0.3; },
        null, { timeout: 60000 }).then(() => true, () => false);
    const fresh = t.renders.slice(before);
    const shown = await t.toasts();
    const right = fresh.length === want.length && fresh.every(r => {
        const part = want.find(([start]) => r.text.startsWith(start));
        return part && r.voice === part[1] && r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44;
    });
    t.check(done && played && right && shown.length === 0, `${label}: renders=${JSON.stringify(fresh.map(r => [r.status, r.voice, r.text]))} toasts=${JSON.stringify(shown)}`);
    // Let it finish: the next case's narration would queue behind it.
    await page.waitForFunction(() => document.getElementById('tts_audio')?.paused, null, { timeout: 120000 }).catch(() => { /* the next case's check shows it */ });
}
