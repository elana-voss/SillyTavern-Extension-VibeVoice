// Stage stops05 of run.mjs: each of ST's seven ways to stop TTS during a long
// render of Mira's: TTS Playback (Stop), a chat change, a swipe, the last
// message deleted, Narrate on another message, Narrate all and /speak. For
// each: the render's request aborted, its audio never played, no toast, the
// server's log one more 499 line (with --serverlog); where the stop starts a
// narration of its own (Narrate, Narrate all, /speak) that one renders (200)
// and plays, else the next narration renders at once.
// `t` is run.mjs's bed: its page, records and helpers.

const SHORT = 'Hold the lamp a little higher, please.';
const SPOKEN = 'A short line for the speak command.';

/** Runs the seven stops in turn. */
export async function sevenStops(t) {
    const c = (js, arg) => t.page.evaluate(js, arg);
    await stopDuring(t, 'Stop (TTS Playback)', () => c(() => document.getElementById('ttsExtensionMenuItem').click()));
    await stopDuring(t, 'a chat change', () => t.openChat('Seraphina'));
    await stopDuring(t, 'a swipe', () => c(() => SillyTavern.getContext().swipe.left()), { swipes: true });
    await stopDuring(t, 'the last message deleted', () => c(() => SillyTavern.getContext().deleteLastMessage()));
    await stopDuring(t, 'Narrate on another message', () => c(() => [...document.querySelectorAll('#chat .mes')].at(-2).querySelector('.mes_narrate').click()),
        { starts: SHORT });
    await stopDuring(t, 'Narrate all', () => c(() => document.getElementById('ttsExtensionNarrateAll').click()), { starts: 'first' });
    await stopDuring(t, '/speak', () => c(s => SillyTavern.getContext().executeSlashCommandsWithOptions(`/speak voice="Mira" ${s}`), SPOKEN),
        { starts: SPOKEN });
}

/** Mira's chat ending in SHORT then the long message (with a first swipe when asked). */
async function setUp(t, swipes) {
    await t.addMessage('Mira', SHORT);
    await t.page.evaluate(async ({ text, swipes }) => {
        const c = SillyTavern.getContext();
        const mes = { name: c.name2, is_user: false, is_system: false, send_date: Date.now(), mes: text, extra: {} };
        if (swipes) Object.assign(mes, { swipes: ['An answer swiped away.', text], swipe_id: 1, swipe_info: [{}, {}] });
        c.chat.push(mes);
        c.addOneMessage(mes);
        await c.saveChat();
    }, { text: t.LONG, swipes });
    await t.openChat('Mira', t.EMMA);
}

/** The long render started, `act` 1.5 s into it; then what the stop should have done. */
async function stopDuring(t, what, act, { swipes = false, starts = null } = {}) {
    const { page } = t;
    await setUp(t, swipes);
    await page.evaluate(() => { const el = document.getElementById('tts_audio'); if (el) { el.pause(); el.removeAttribute('src'); } });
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
        await t.speak('Seraphina', t.CARTER);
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
