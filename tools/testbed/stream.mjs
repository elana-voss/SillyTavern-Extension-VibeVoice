// Stage stream05 of run.mjs: ST's TTS while a reply streams in. The bed's ST is
// set to a Custom (OpenAI-compatible) chat completion source, BASE_URL and MODEL
// (the owner's subscription endpoint: nothing billed beyond it), streaming on and
// max tokens low; the key is read from NANOGPT_API_KEY at run time and given only
// to the bed's ST (its secrets API, so its own data folder), never logged. Each case
// asks Mira for one reply (an *action* and quotes over five short paragraphs), reads
// the reply ST received (the chat's last message) and checks the texts that reached
// the server against what ST's TTS code (public/scripts/extensions/tts/index.js)
// makes of that reply, every other TTS setting off:
//   paragraphs  Auto generation + Narrate by paragraphs (when streaming) + (when not
//               streaming): each tick (1254-1289) speaks the reply up to its next
//               line end, less what was spoken (1146-1165), pushed unsplit (1188-1190),
//               the rest at the end (1580). Which line ends a tick meets depends on
//               how fast the reply streams, so the check is that the texts are, in
//               order, the reply cut at some of its line ends, each piece as ST
//               cleans it (671-723), those of no letter or digit not sent.
//   whole       Auto generation alone: the whole reply once, at the end (1192, 274-276).
// A generation per case: at most two per full run. Texts go to
// <shots>/stream-texts.json for hear.mjs. A STREAM line tells how the reply arrived
// (streamed tokens, event times, the last message's length and first line end per
// change; each change in the log's STREAM samples). `t` is run.mjs's bed.
import { mapRows, renderedAll, settle } from './settings.mjs';

/** The owner's subscription endpoint and model (plan, row 32): no other nano-gpt URL is used. */
const BASE_URL = 'https://nano-gpt.com/api/subscription/v1';
const MODEL = 'z-ai/glm-5.3';
const MAX_TOKENS = '800';
// Five paragraphs, so line ends arrive over several of ST's 1000 ms ticks (index.js:43, 1242): two paragraphs
// streamed in 2.9 s, their one line end 300 ms before GENERATION_ENDED, and no tick met it (run of X a5b7323).
const PROMPT = 'Answer in character in exactly five short paragraphs separated by blank lines, each one or two sentences. '
    + 'Among them: an action in *asterisks* and lines of speech in "double quotes".';
const PERIODIC = '#tts_periodic_auto_generation';

const stream = (name, label, on, piecewise) => ({
    name,
    async run(t) {
        const { page } = t;
        if (!process.env.NANOGPT_API_KEY) {
            t.check(false, `${name}: NANOGPT_API_KEY is not set, no reply can be generated`);
            return;
        }
        await connect(t);
        await t.openChat('Mira');
        await t.switches(on);
        await mapRows(t, ['[Default Voice]', 'Mira', 'User'], t.VOICES[0]);
        await t.silence();
        await t.toasts();
        const before = t.requests.length;
        const replied = await generate(t);
        await settle(t);
        const sent = t.requests.slice(before);
        const shown = await t.toasts();
        t.record(name, sent);
        const reply = await page.evaluate(() => SillyTavern.getContext().chat.at(-1));
        t.log('REPLY', JSON.stringify(reply?.mes ?? null));
        const texts = sent.map(r => r.text);
        const speakable = texts.every(x => /[\p{L}\p{N}]/u.test(x));
        let same = false;
        let want = null;
        let cut = false;
        if (replied && reply && !reply.is_user) {
            const clean = await cleaner(t, reply.name, reply.mes);
            if (piecewise) {
                same = cutsMatch(reply.mes, texts, clean);
                cut = firstCutEarly(reply.mes, texts, clean);
            } else {
                want = [clean(reply.mes)].filter(x => x && /[\p{L}\p{N}]/u.test(x));
                same = texts.length === want.length && texts.every((x, i) => x === want[i]);
            }
        }
        // Not exercised, so not passed: an empty reply, or (paragraphs) no text cut by a tick. Only a tick cuts
        // the reply at a line end (1273-1283, 1146-1147): with periodic + streaming ST never splits it otherwise
        // (1188-1190). Request times cannot show it: ST's job queue is itself polled every 1000 ms (1573, 602-607),
        // so a tick's text may reach the server after GENERATION_ENDED.
        const unexercised = !/[\p{L}\p{N}]/u.test(reply?.mes ?? '') ? 'the reply has no words'
            : piecewise && !cut ? `periodic path not exercised (line end: ${reply.mes.trim().includes('\n')}, texts: ${texts.length}, the first cut at a line end before the reply's end: ${cut})` : '';
        t.check(replied && !unexercised && renderedAll(t, sent.length) && same && speakable && shown.length === 0,
            `${name} (${label}): ${unexercised ? `${unexercised}; ` : ''}reply=${JSON.stringify(reply?.mes ?? null)} sent=${JSON.stringify(texts)}`
            + `${same || !want ? '' : ` want=${JSON.stringify(want)}`}${same || want ? '' : ' (not the reply cut at line ends: a piece dropped may be ST\'s, index.js:1141 after a lone "\\n" tick, a repeat 1146 at a line end at 0)'}`
            + ` toasts=${JSON.stringify(shown)}`);
    },
});

export const STREAMS = [
    stream('paragraphs', 'streaming, Narrate by paragraphs (when streaming) on', ['#tts_auto_generation', PERIODIC, '#tts_narrate_by_paragraphs'], true),
    stream('whole', 'streaming, both Narrate by paragraphs off', ['#tts_auto_generation'], false),
];

/** The bed's ST set to the Custom source, BASE_URL, MODEL, streaming on, the key given, and connected; once per run. */
let connected = false;
async function connect(t) {
    if (connected) return;
    const ok = await t.page.evaluate(async ([url, model, maxTokens, key]) => {
        const c = SillyTavern.getContext();
        const r = await fetch('/api/secrets/write', {
            method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ key: 'api_key_custom', value: key, label: 'testbed' }),
        });
        if (!r.ok) return `the bed's secrets API answered HTTP ${r.status}`;
        $('#main_api').val('openai').trigger('change');
        $('#chat_completion_source').val('custom').trigger('change');
        $('#custom_api_url_text').val(url).trigger('input');
        $('#custom_model_id').val(model).trigger('input');
        $('#openai_max_tokens').val(maxTokens).trigger('input');
        $('#stream_toggle').prop('checked', true).trigger('change');
        $('#api_button_openai').trigger('click');
        return '';
    }, [BASE_URL, MODEL, MAX_TOKENS, process.env.NANOGPT_API_KEY]);
    if (ok) throw new Error(ok);
    // ST bypasses the Custom source's status check (openai.js:4536-4570): the first generation shows whether the key works.
    await t.page.waitForTimeout(3000);
    const [streaming, status] = await t.page.evaluate(() => [$('#stream_toggle').prop('checked'), String(SillyTavern.getContext().onlineStatus)]);
    if (!streaming) throw new Error('the bed\'s ST has streaming off');
    t.summary('CONFIGURED', BASE_URL, MODEL, `max tokens ${MAX_TOKENS}, streaming on, ST's status: ${status.slice(0, 60)}`);
    connected = true;
}

/** Sends PROMPT as the persona and waits for the character's reply drawn (CHARACTER_MESSAGE_RENDERED) or an error toast. */
async function generate(t) {
    await t.page.evaluate(p => {
        const c = SillyTavern.getContext();
        window.__replied = false;
        window.__onReply = () => { window.__replied = true; };
        c.eventSource.once(c.eventTypes.CHARACTER_MESSAGE_RENDERED, window.__onReply);
        // How the reply arrives: a line per change of the last message (length, first line end, text shown),
        // the times of the generation's events and the count of streamed tokens, from the click on.
        const t0 = performance.now();
        const ms = () => Math.round(performance.now() - t0);
        const s = window.__stream = { samples: [], events: [], tokens: 0, periodic: !!c.extensionSettings.tts?.periodic_auto_generation };
        let prev = '';
        s.timer = setInterval(() => {
            const m = c.chat.at(-1);
            if (!m) return;
            const line = `${m.is_user ? 'user' : 'char'} mes=${m.mes.length} nl=${m.mes.indexOf('\n')} shown=${$('#chat .mes').last().find('.mes_text').text().length}`;
            if (line !== prev) s.samples.push(`${ms()}ms ${line}`);
            prev = line;
        }, 100);
        for (const e of ['GENERATION_STARTED', 'GENERATION_ENDED', 'CHARACTER_MESSAGE_RENDERED']) {
            c.eventSource.once(c.eventTypes[e], () => s.events.push(`${e}@${ms()}ms`));
        }
        s.onToken = () => { s.tokens++; };
        c.eventSource.on(c.eventTypes.STREAM_TOKEN_RECEIVED, s.onToken);
        $('#send_textarea').val(p).trigger('input');
        $('#send_but').trigger('click');
    }, PROMPT);
    // An error toast (ST's for a refused generation) or the time out: the generation stopped and its listener
    // removed, so the next case's reply is its own.
    const replied = await t.page.waitForFunction(() => window.__replied || window.__toasts.some(x => /error|fail|invalid|unauthori|refused|denied|\b[45]\d\d\b/i.test(x)),
        null, { timeout: 180000 }).then(() => t.page.evaluate(() => window.__replied), () => false);
    if (!replied) {
        await t.page.evaluate(() => {
            const c = SillyTavern.getContext();
            c.eventSource.removeListener(c.eventTypes.CHARACTER_MESSAGE_RENDERED, window.__onReply);
            $('#mes_stop').trigger('click');
        });
        await t.page.waitForTimeout(2000);
    }
    const s = await t.page.evaluate(() => {
        const c = SillyTavern.getContext();
        const s = window.__stream;
        clearInterval(s.timer);
        c.eventSource.removeListener(c.eventTypes.STREAM_TOKEN_RECEIVED, s.onToken);
        return { samples: s.samples, events: s.events, tokens: s.tokens, periodic: s.periodic };
    });
    t.log('STREAM samples', JSON.stringify(s.samples));
    t.summary('STREAM', `periodic=${s.periodic} tokens=${s.tokens} events=${s.events.join(',')} changes=${s.samples.length}`
        + ` first=${s.samples[0] ?? '-'} last=${s.samples.at(-1) ?? '-'}`);
    return replied;
}

/**
 * ST's cleaning of a job's text with every other setting off (index.js:671-723): macros
 * (674, by the page's own substituteParams), asterisks dropped (688), images removed (707),
 * whitespace collapsed (714), "<name>:" at the start removed unless names are shown (720-723).
 */
async function cleaner(t, name, reply) {
    // Every piece the check may take, its macros substituted up front, so the cleaning is synchronous.
    const [show, substituted] = await t.page.evaluate(([texts]) => {
        const c = SillyTavern.getContext();
        return [!!c.powerUserSettings?.allow_name2_display, texts.map(x => c.substituteParams(x))];
    }, [pieces(reply)]);
    const macros = new Map(pieces(reply).map((x, i) => [x, substituted[i]]));
    const lead = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`, 'gm');
    return text => {
        let x = macros.get(text).replaceAll('*', '').trim();
        x = x.replace(/!\[.*?]\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
        return show ? x : x.replace(lead, '');
    };
}

/** Every slice of the reply between two of its line ends (or its start and end). */
export function pieces(text) {
    const cuts = [0, ...[...text.matchAll(/\n/g)].map(m => m.index), text.length];
    const out = new Set();
    for (let i = 0; i < cuts.length; i++) for (let j = i + 1; j < cuts.length; j++) out.add(text.slice(cuts[i], cuts[j]));
    return [...out];
}

/**
 * Whether a tick cut the reply: more than one text sent, the first being a piece
 * (cleaned by `clean`) that ends at a line end with words still after it.
 */
export function firstCutEarly(text, sent, clean) {
    const ends = [...text.matchAll(/\n/g)].map(m => m.index).filter(k => /[\p{L}\p{N}]/u.test(text.slice(k)));
    const starts = [0, ...ends];
    return sent.length > 1 && ends.some(k => starts.some(i => i < k && clean(text.slice(i, k)) === sent[0]));
}

/**
 * Whether `sent` is the reply cut at some of its line ends, in order, each piece
 * cleaned by `clean`, the empty ones and those of no letter or digit dropped.
 */
export function cutsMatch(text, sent, clean) {
    const cuts = [0, ...[...text.matchAll(/\n/g)].map(m => m.index), text.length];
    const memo = new Map();
    const from = (i, j) => {
        if (i === cuts.length - 1) return j === sent.length;
        const key = `${i},${j}`;
        if (memo.has(key)) return memo.get(key);
        let ok = false;
        for (let k = i + 1; k < cuts.length && !ok; k++) {
            const piece = clean(text.slice(cuts[i], cuts[k]));
            const spoken = piece && /[\p{L}\p{N}]/u.test(piece);
            ok = spoken ? j < sent.length && sent[j] === piece && from(k, j + 1) : from(k, j);
        }
        memo.set(key, ok);
        return ok;
    };
    return from(0, 0);
}
