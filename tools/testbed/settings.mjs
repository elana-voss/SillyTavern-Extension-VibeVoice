// Stage settings05 of run.mjs: each of ST's TTS settings switched on once (the
// rest off, as the baseline case has them all), on one message that holds every
// kind of text ST treats differently: two quotes, narration between them, a lone
// "—" between a quote and an *action*, a code block, a <tag>block</tag>, a
// markdown image and a German sentence. Each case checks that the texts reaching
// the server (every POST /render, in order) are exactly what ST's TTS code
// (SillyTavern public/scripts/extensions/tts/index.js) makes of the message under
// that setting, less those with no letter or digit (the extension sends none,
// src/provider.mjs generateTts), and that none without a letter or digit is sent.
// The texts sent are written to <shots>/settings-texts.json for hear.mjs. The
// voice map's [Default Voice], disabled and per-character rows are voicemap.mjs's
// cases; streaming and periodic auto generation are stream.mjs's (stage stream05).
// `t` is run.mjs's bed.
import fs from 'node:fs';
import path from 'node:path';

/** The message. Lines matter: Narrate by paragraphs splits at '\n' (index.js:279). */
export const MESSAGE = '"Good evening," Mira says. The rain has stopped. "Come in." — *She smiles.*\n'
    + '```js\nlet tea = 2;\n```\n<note>Hidden plan</note>\n![map](map.png)\nDer Regen hat aufgehört.';
/** extra.display_text, which Narrate only the translated text reads (index.js:671). */
const TRANSLATED = '"Guten Abend," sagt Mira. *Sie lächelt.*';
const REGEX = '/The rain has stopped\\./g';
/** Seraphina's first message, as ST's bundled card default/content/default_Seraphina.png has it, and its three quotes. */
const SERAPHINA = '*You wake with a start, recalling the events that led you deep into the forest and the beasts that assailed you. The memories fade as your eyes adjust to the soft glow emanating around the room.* "Ah, you\'re awake at last. I was so worried, I found you bloodied and unconscious." *She walks over, clasping your hands in hers, warmth and comfort radiating from her touch as her lips form a soft, caring smile.* "The name\'s Seraphina, guardian of this forest — I\'ve healed your wounds as best I could with my magic. How are you feeling? I hope the tea helps restore your strength." *Her amber eyes search yours, filled with compassion and concern for your well being.* "Please, rest. You\'re safe here. I\'ll look after you, but you need to rest. My magic can only do so much to heal you."';
const SERAPHINA_QUOTES = [
    'Ah, you\'re awake at last. I was so worried, I found you bloodied and unconscious.',
    'The name\'s Seraphina, guardian of this forest — I\'ve healed your wounds as best I could with my magic. How are you feeling? I hope the tea helps restore your strength.',
    'Please, rest. You\'re safe here. I\'ll look after you, but you need to rest. My magic can only do so much to heal you.',
];
const WARM_UP ='A first line, so the next one counts as new.';

// Every setting off (index.js:671-763): macros none (674), asterisks dropped but
// their text kept (688), the image removed (707), whitespace collapsed (714).
const BASE = '"Good evening," Mira says. The rain has stopped. "Come in." — She smiles. ```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.';

const MULTI = '#tts_multi_voice_enabled';
const MIRA_ROWS = ['Mira ("Quotes")', 'Mira (*Text inside asterisks*)', 'Mira (Other text)'];

/**
 * A case: the checkboxes `on` (run.mjs switches(): the rest off), the regex
 * pattern and playback rate, the message (`user`: the persona's; `extra`), how
 * it is spoken (`act`: narrate, auto, auto-user, off) and the texts wanted.
 */
const setting = (name, label, { on = [], pattern = '', rate = 1, display = null, user = false, act = 'narrate', message = MESSAGE }, want) => ({
    name,
    async run(t) {
        const [a] = t.VOICES;
        if (act === 'auto') {
            // A chat change clears ST's last spoken message (index.js:1098), which a later message
            // containing it would be cut by (1159-1162); auto generation off meanwhile, so opening
            // a chat speaks nothing.
            await t.openChat('Mira');
            await t.switches([]);
            await t.openChat('Seraphina');
        }
        await t.openChat('Mira');
        await t.switches(on);
        await setInput(t, '#tts_regex_pattern', pattern, 'input');
        await setInput(t, '#playback_rate', String(rate), 'input');
        // Under Multi-voice ST's map has the part rows instead of a character's own (index.js:1326-1335).
        const rows = on.includes(MULTI) ? MIRA_ROWS : ['Mira', 'User'];
        await mapRows(t, ['[Default Voice]', ...rows], a);
        await speak(t, name, label, { display, user, act, rate, message }, want);
    },
});

/** Every case, in the order a full run takes them; `want` from index.js, file:line beside each. */
export const SETTINGS = [
    setting('baseline', 'every setting off', {}, [BASE]),
    // 676-679: a ``` block removed before anything else.
    setting('skip-codeblocks', 'Skip codeblocks', { on: ['#tts_skip_codeblocks'] },
        ['"Good evening," Mira says. The rain has stopped. "Come in." — She smiles. <note>Hidden plan</note> Der Regen hat aufgehört.']),
    // 681-683: <x>...</x> removed.
    setting('skip-tags', 'Skip <tagged> blocks', { on: ['#tts_skip_tags'] },
        ['"Good evening," Mira says. The rain has stopped. "Come in." — She smiles. ```js let tea = 2; ``` Der Regen hat aufgehört.']),
    // 686-687: *text* removed with its asterisks.
    setting('ignore-asterisks', 'Ignore *text inside asterisks*', { on: ['#tts_narrate_dialogues'] },
        ['"Good evening," Mira says. The rain has stopped. "Come in." — ```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.']),
    // 685: the asterisks kept.
    setting('pass-asterisks', 'Pass asterisks to the TTS engine', { on: ['#tts_pass_asterisks'] },
        ['"Good evening," Mira says. The rain has stopped. "Come in." — *She smiles.* ```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.']),
    // 701-704, 780-839: the quotes joined by " ... " (the extension sets no separator).
    setting('only-quotes', 'Only narrate "quotes"', { on: ['#tts_narrate_quoted'] }, ['"Good evening," ... "Come in."']),
    // 543-597: quotes, then the rest as other text; the asterisks already dropped (688), so no action part.
    setting('multi-voice', 'Different voices for quotes, *asterisks* and other text', { on: [MULTI] },
        ['Good evening,', 'Mira says. The rain has stopped.', 'Come in.', '— She smiles. ```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.']),
    // Multi-voice with Pass asterisks, so the *action* is its own part: the lone "—" before it is a part
    // of no letter (553-554), which the extension does not send.
    setting('multi-voice-asterisks', 'Multi-voice + Pass asterisks: the lone "—" not sent', { on: [MULTI, '#tts_pass_asterisks'] },
        ['Good evening,', 'Mira says. The rain has stopped.', 'Come in.', 'She smiles.', '```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.']),
    // 274-293: one job per line; "```" has no letter (not sent), the image line is empty (707, 726-729).
    setting('paragraphs', 'Narrate by paragraphs', { on: ['#tts_narrate_by_paragraphs'] },
        ['"Good evening," Mira says. The rain has stopped. "Come in." — She smiles.', '```js', 'let tea = 2;', '<note>Hidden plan</note>', 'Der Regen hat aufgehört.']),
    // 671: display_text instead of the message; off, the message.
    setting('translated-on', 'Narrate only the translated text', { on: ['#tts_narrate_translated_only'], display: TRANSLATED },
        ['"Guten Abend," sagt Mira. Sie lächelt.']),
    setting('translated-off', 'translated text present, the setting off', { display: TRANSLATED }, [BASE]),
    // 691-699: the match removed, spaces collapsed; off, the pattern is not used.
    setting('regex-on', `Apply regex ${REGEX}`, { on: ['#tts_apply_regex'], pattern: REGEX },
        ['"Good evening," Mira says. "Come in." — She smiles. ```js let tea = 2; ``` <note>Hidden plan</note> Der Regen hat aufgehört.']),
    setting('regex-off', `regex ${REGEX} set, Apply regex off`, { pattern: REGEX }, [BASE]),
    // 361: the rate is the player's; the text is the baseline's.
    setting('rate', 'playback rate 2.00', { rate: 2 }, [BASE]),
    // 1101-1194 via CHARACTER_MESSAGE_RENDERED (1580): the whole message (1192), as narrated.
    setting('auto', 'Auto generation, a character message', { on: ['#tts_auto_generation'], act: 'auto' }, [BASE]),
    // 1177-1180 via USER_MESSAGE_RENDERED (1581): a persona message only with Narrate user messages.
    setting('auto-user-off', 'Auto generation, a persona message, Narrate user messages off', { on: ['#tts_auto_generation'], user: true, act: 'auto' }, []),
    setting('auto-user-on', 'Auto generation, a persona message, Narrate user messages on',
        { on: ['#tts_auto_generation', '#tts_narrate_user'], user: true, act: 'auto' }, [BASE]),
    // The owner's settings (Only quotes, Multi-voice, Narrate by paragraphs both) on Seraphina's greeting
    // (ST's bundled card): asterisks dropped (688), the quotes joined by " ... " (701-704), each quote a part
    // and each " ... " a part of no letter (543-597), which is not sent.
    setting('owner-seraphina', 'the owner\'s settings, Seraphina\'s greeting',
        { on: ['#tts_narrate_quoted', MULTI, '#tts_narrate_by_paragraphs', '#tts_periodic_auto_generation'], message: SERAPHINA }, SERAPHINA_QUOTES),
    // 212-214: TTS off, the worker does nothing. Last: the queued job stays (it would play once TTS is on
    // again, an ST quirk), so the case reloads the page.
    setting('enabled-off', 'TTS disabled', { act: 'off' }, []),
];

/** Sets an input's value and fires the event ST listens to (index.js:1552, 1554). */
async function setInput(t, selector, value, event) {
    await t.page.evaluate(([s, v, e]) => {
        const el = document.querySelector(s);
        if (el.value === v) return;
        el.value = v;
        el.dispatchEvent(new Event(e, { bubbles: true }));
    }, [selector, value, event]);
}

/** The bed's requests settled: each sent one answered or failed, and nothing new for `quiet` ms. */
export async function settle(t, quiet = 4000) {
    let seen = -1;
    while (seen !== t.requests.length) {
        seen = t.requests.length;
        await t.waitFor(() => t.sent() === t.renders.length + t.aborted.length, 180000);
        await t.page.waitForTimeout(quiet);
    }
    await t.page.waitForFunction(() => document.getElementById('tts_audio')?.paused !== false, null, { timeout: 180000 })
        .catch(() => { /* the next case's check shows it */ });
}

/** Pushes the message, speaks it as `act` says and checks the texts sent against `want`. */
async function speak(t, name, label, { display, user, act, rate, message }, want) {
    const { page } = t;
    const extra = display ? { display_text: display } : {};
    if (act === 'auto') {
        // ST speaks no first message event of a chat it has not spoken in (index.js:1120-1128, 1141):
        // a first message, spoken or not, then the case's own.
        await t.pushMessage(WARM_UP);
        await emitRendered(t, false);
        await settle(t);
    }
    await t.silence();
    await t.toasts();
    const before = t.requests.length;
    await t.pushMessage(message, { user, extra });
    let rateSeen = null;
    if (act === 'auto') {
        await emitRendered(t, user);
    } else if (act === 'off') {
        await page.locator('#tts_enabled').uncheck();
        await page.waitForTimeout(1000);
        await page.evaluate(() => [...document.querySelectorAll('#chat .mes')].pop().querySelector('.mes_narrate').click());
    } else {
        await t.narrateLast();
        if (rate !== 1) {
            rateSeen = await page.waitForFunction(() => { const el = document.getElementById('tts_audio'); return el?.currentTime > 0.2 && el.playbackRate; },
                null, { timeout: 180000 }).then(h => h.jsonValue(), () => null);
        }
    }
    await settle(t);
    const sent = t.requests.slice(before);
    const shown = await t.toasts();
    t.record(name, sent);
    const speakable = sent.every(r => /[\p{L}\p{N}]/u.test(r.text));
    const same = sent.length === want.length && sent.every((r, i) => r.text === want[i]);
    const ok = renderedAll(t, sent.length) && same && speakable && shown.length === 0 && (rate === 1 || rateSeen === rate);
    t.check(ok, `${name} (${label}): sent=${JSON.stringify(sent.map(r => r.text))}${same ? '' : ` want=${JSON.stringify(want)}`}`
        + `${rate === 1 ? '' : ` rate=${rateSeen}`} toasts=${JSON.stringify(shown)}`);
    if (act === 'off') await t.reload();
    if (rate !== 1) await setInput(t, '#playback_rate', '1', 'input');
}

/** The last `count` renders answered 200 with audio. */
export function renderedAll(t, count) {
    return count === 0 || t.renders.slice(-count).every(r => r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44);
}

/** ST's event after a message is drawn, as its generation sends it (index.js:1580-1581). */
function emitRendered(t, user) {
    return t.page.evaluate(async u => {
        const c = SillyTavern.getContext();
        await c.eventSource.emit(u ? c.eventTypes.USER_MESSAGE_RENDERED : c.eventTypes.CHARACTER_MESSAGE_RENDERED, c.chat.length - 1);
    }, user);
}

/** The voice map's rows set to `voice`. */
export async function mapRows(t, rows, voice) {
    for (const row of rows) {
        const select = t.voiceRow(row);
        await select.waitFor({ timeout: 20000 });
        await select.selectOption(voice);
    }
    await t.page.waitForTimeout(500);
}

/** Writes the texts each case sent, for hear.mjs, to <shots>/<name>. */
export function writeTexts(shots, records, name = 'settings-texts.json') {
    const file = path.join(shots, name);
    fs.writeFileSync(file, JSON.stringify(records, null, 1) + '\n');
    return file;
}
