// Stage voicemap05 of run.mjs: every assignment ST's TTS voice map offers,
// Carter and Emma alternated so each case is heard in the voice it should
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
// toast). `t` is run.mjs's bed: its page, records and helpers.

const DEFAULT = '[Default Voice]';
const DISABLED = 'disabled';
const GROUP = 'Testbed Group';
const LINE = 'Mira speaks this line for the voice map.';
const MIXED = '"Straight quotes open it," she said. *She lifts the lantern.* «Guillemets close it.»';
const USER_LINE = '"Persona quotes first," I answer, and wait.';

/** Runs every case in turn. */
export async function everyAssignment(t) {
    const { CARTER: C, EMMA: E } = t;
    await t.addMessage('Mira', LINE);
    await setRows(t, { [DEFAULT]: E, Mira: C });
    await hear(t, '[Default Voice] (/speak as SillyTavern System)', speakAs('SillyTavern System', 'The system speaks in the default voice.'), [['The system', E]]);
    await setRows(t, { [DEFAULT]: C, Mira: DEFAULT });
    await hear(t, 'Mira on [Default Voice] falls back to it', narrateLast, [['Mira speaks', C]]);
    await setRows(t, { [DEFAULT]: C, Mira: E });
    await hear(t, 'Mira in her own voice', narrateLast, [['Mira speaks', E]]);
    await t.openChat('Seraphina', C);
    await hear(t, 'Seraphina in her own voice', narrateLast, [['', C]]);
    await t.openChat('Mira');
    // ST's fault, not the extension's: onNarrateText (tts index.js:181-206) loads the unrestricted map, queues
    // the job and restores the chat's map at once (initVoiceMap(false)); the queued part is read on the next
    // 1 s worker tick (processTtsQueue :636), when a provider that answers within the second has had the map
    // restored: ST's own toast, no render.
    await hear(t, '/speak voice=Seraphina from Mira\'s chat (not in it; ST\'s fault: its toast)', speakAs('Seraphina', 'Seraphina is not in this chat.'), /Seraphina not in voicemap/);
    await hear(t, '/speak voice=a name in no map', speakAs('Nobody Here', 'No one has this name.'), /Specified voice for Nobody Here was not found/);

    await setRows(t, { User: C, Mira: E });
    await toggle(t, '#tts_narrate_user', true);
    await pushMessage(t, 'The persona speaks this line in Carter.', true);
    await hear(t, 'the user persona (Narrate user messages on)', narrateLast, [['The persona', C]]);

    await setRows(t, { Mira: DISABLED });
    await pushMessage(t, LINE, false);
    await hear(t, 'Mira disabled', narrateLast, /TTS voice for Mira is disabled/);
    await setRows(t, { [DEFAULT]: DISABLED, Mira: DEFAULT });
    await hear(t, '[Default Voice] disabled, Mira on it', narrateLast, /TTS voice for Mira is disabled/);
    await setRows(t, { [DEFAULT]: C, Mira: E });

    await multiVoice(t);
    await toggle(t, '#tts_narrate_user', false);
    await group(t);
}

/** Under multi-voice each part row alone in Carter, the other two in Emma; the persona's rows too. */
async function multiVoice(t) {
    const { CARTER: C, EMMA: E } = t;
    await toggle(t, '#tts_multi_voice_enabled', true);
    await toggle(t, '#tts_pass_asterisks', true);
    await pushMessage(t, MIXED, false);
    const rows = ['Mira ("Quotes")', 'Mira (*Text inside asterisks*)', 'Mira (Other text)'];
    for (const alone of rows) {
        await setRows(t, Object.fromEntries(rows.map(r => [r, r === alone ? C : E])));
        const v = r => (r === alone ? C : E);
        await hear(t, `multi-voice, ${alone} in Carter`, narrateLast, [
            ['Straight quotes', v(rows[0])], ['she said', v(rows[2])], ['She lifts', v(rows[1])], ['Guillemets', v(rows[0])],
        ]);
    }
    await setRows(t, { 'User ("Quotes")': E, 'User (Other text)': C });
    await pushMessage(t, USER_LINE, true);
    await hear(t, 'multi-voice, the persona\'s Quotes in Emma, Other text in Carter', narrateLast, [['Persona quotes', E], ['I answer', C]]);
    await toggle(t, '#tts_pass_asterisks', false);
    await toggle(t, '#tts_multi_voice_enabled', false);
}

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
    await page.evaluate(async () => {
        const c = SillyTavern.getContext();
        for (const [who, mes] of [['Seraphina', 'Seraphina speaks in the group.'], ['Mira', 'Mira answers in the group.']]) {
            const ch = c.characters.find(x => x.name === who);
            const m = { name: who, original_avatar: ch.avatar, is_user: false, is_system: false, send_date: Date.now(), mes, extra: {} };
            c.chat.push(m);
            c.addOneMessage(m);
        }
        await c.saveChat();
    });
    await page.waitForTimeout(2500);
    await setRows(t, { Seraphina: t.EMMA, Mira: t.CARTER });
    const narrate = at => () => page.evaluate(i => [...document.querySelectorAll('#chat .mes')].at(i).querySelector('.mes_narrate').click(), at);
    await hear(t, 'group: Seraphina', narrate(-2), [['Seraphina speaks', t.EMMA]]);
    await hear(t, 'group: Mira', narrate(-1), [['Mira answers', t.CARTER]]);
}

/** Sets voice map rows by their label; waits for each row (ST rebuilds the map on a chat or setting change). */
async function setRows(t, rows) {
    for (const [label, voice] of Object.entries(rows)) {
        const select = t.page.locator('.tts_voicemap_block_char').filter({ has: t.page.locator(`span:text-is('${label}')`) }).locator('select');
        await select.waitFor({ timeout: 20000 });
        await select.selectOption(voice);
    }
    await t.page.waitForTimeout(500);
}

async function toggle(t, id, on) {
    if ((await t.page.locator(id).isChecked()) !== on) await t.page.locator(id).setChecked(on);
    await t.page.waitForTimeout(2500);
}

/** Adds a message to the open chat: the persona's, else the character's (run.mjs's addMessage waits for the character's last message, which a persona's message hides). */
async function pushMessage(t, text, user) {
    await t.page.evaluate(async ([x, u]) => {
        const c = SillyTavern.getContext();
        const m = { name: u ? c.name1 : c.name2, is_user: u, is_system: false, send_date: Date.now(), mes: x, extra: {} };
        c.chat.push(m);
        c.addOneMessage(m);
        await c.saveChat();
    }, [text, user]);
    await t.page.waitForTimeout(1000);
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
    await page.evaluate(() => { const el = document.getElementById('tts_audio'); if (el) { el.pause(); el.removeAttribute('src'); } });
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
