// Stage stops05 of run.mjs: each of ST's seven ways to stop TTS during a long
// render of Mira's: TTS Playback (Stop), a chat change, a swipe, the last
// message deleted, Narrate on another message, Narrate all and /speak. For
// each: the render's request aborted, its audio never played, no toast, the
// server's log one more 499 line (with --serverlog); where the stop starts a
// narration of its own (Narrate, Narrate all, /speak) that one renders (200)
// and plays, else the next narration renders at once. Mira speaks in the
// second of run.mjs's --voices, Seraphina in the first. Each stop is a case
// run.mjs's --case names. `t` is run.mjs's bed: its page, records and helpers.

const SHORT = 'Hold the lamp a little higher, please.';
const SPOKEN = 'A short line for the speak command.';

const click = id => t => t.page.evaluate(x => document.getElementById(x).click(), id);
const call = js => t => t.page.evaluate(js);

/** The seven stops, each a case: its name, what it is, how it stops and its options for stopDuring. */
export const STOPS = [
    ['stop', 'Stop (TTS Playback)', click('ttsExtensionMenuItem')],
    ['chat', 'a chat change', t => t.openChat('Seraphina')],
    ['swipe', 'a swipe', call(() => SillyTavern.getContext().swipe.left()), { swipes: true }],
    ['delete', 'the last message deleted', call(() => SillyTavern.getContext().deleteLastMessage())],
    ['narrate', 'Narrate on another message', call(() => [...document.querySelectorAll('#chat .mes')].at(-2).querySelector('.mes_narrate').click()),
        { starts: SHORT }],
    ['narrate-all', 'Narrate all', click('ttsExtensionNarrateAll'), { starts: 'first' }],
    ['speak', '/speak', t => t.page.evaluate(s => SillyTavern.getContext().executeSlashCommandsWithOptions(`/speak voice="Mira" ${s}`), SPOKEN),
        { starts: SPOKEN }],
].map(([name, what, act, options]) => ({ name, run: t => stopDuring(t, what, () => act(t), options) }));

/** Mira's chat ending in SHORT then the long message (with an earlier swipe when asked), Mira in the second voice, ST's three switches off. */
async function setUp(t, swipes) {
    await t.addMessage('Mira', SHORT);
    await t.switches([]);
    await t.pushMessage(t.LONG, { swipes: swipes ? ['An answer swiped away.'] : [] });
    await t.openChat('Mira', t.VOICES[1]);
}

/** The long render started, `act` 1.5 s into it; then what the stop should have done. */
async function stopDuring(t, what, act, { swipes = false, starts = null } = {}) {
    const { page } = t;
    await setUp(t, swipes);
    await t.silence();
    await t.toasts();
    const [before, abortedBefore, cancelsBefore] = [t.renders.length, t.aborted.length, t.cancels()];
    const started = await t.narrateLast();
    await page.waitForTimeout(1500);
    const at = Date.now();
    await act();
    const played = starts
        ? await page.waitForFunction(() => { const el = document.getElementById('tts_audio'); return el?.src.startsWith('data:audio/') && el.currentTime > 0.5; },
            null, { timeout: 120000 }).then(() => true, () => false)
        : (await page.waitForTimeout(8000), false);
    const ms = Date.now() - at;
    const audio = await page.evaluate(() => { const el = document.getElementById('tts_audio'); return el ? `${el.src.slice(0, 16)} paused=${el.paused}` : 'none'; });
    const shown = await t.toasts();
    const fresh = t.renders.slice(before);
    const longDone = fresh.filter(r => t.LONG.startsWith(r.text)).length;
    const cancels = cancelsBefore === null ? null : t.cancels() - cancelsBefore;
    const common = started && t.aborted.length > abortedBefore && shown.length === 0 && (cancels === null || cancels >= 1);
    const detail = `aborted=${JSON.stringify(t.aborted.slice(abortedBefore))} renders=${JSON.stringify(fresh)} audio=${audio} toasts=${JSON.stringify(shown)} server 499s=${cancels ?? 'not read'} (${ms} ms watched)`;
    if (!starts) {
        t.check(common && fresh.length === 0 && !audio.startsWith('data:audio'), `${what} during a render: nothing played; ${detail}`);
        await t.speak('Seraphina', t.VOICES[0]);
        return;
    }
    // Narrate all queues the whole chat from its first message: its first render is that one.
    const first = fresh[0];
    const own = starts === 'first' ? first && !t.LONG.startsWith(first.text) : first && starts.startsWith(first.text);
    t.check(common && played && own && first.status === 200 && first.type.startsWith('audio/wav') && first.size > 44
        && (starts === 'first' || longDone === 0), `${what} during a render: the old one aborted, its own render 200 and playing; ${detail}`);
    // Narrate all goes on through the chat: stopped here (its next render may be aborted too).
    // A click while nothing plays would narrate the last message: only while playing.
    await page.evaluate(() => { if (!document.getElementById('tts_audio').paused) document.getElementById('ttsExtensionMenuItem').click(); });
    await page.waitForTimeout(1500);
    await t.toasts();
}
