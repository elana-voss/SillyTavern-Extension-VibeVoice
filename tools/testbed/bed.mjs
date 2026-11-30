// What run.mjs and its stages (stops.mjs, voicemap.mjs, settings.mjs,
// stream.mjs) share, so that no stage imports another: whether a text holds a
// letter or digit (the extension sends no other, src/provider.mjs
// generateTts), whether a render answered with audio, setting voice map rows,
// narrating the last message, waiting until the bed's requests settle, and
// writing the texts sent for hear.mjs. `t` is run.mjs's bed: its page,
// requests, renders and helpers.
import fs from 'node:fs';
import path from 'node:path';

/** Whether the text holds a letter or digit. */
export const hasWords = text => /[\p{L}\p{N}]/u.test(text);

/** Whether a render answered 200 with audio. */
export const audible = r => r.status === 200 && r.type.startsWith('audio/wav') && r.size > 44;

/** The last `count` renders answered 200 with audio. */
export function renderedAll(t, count) {
    return count === 0 || t.renders.slice(-count).every(audible);
}

/** Rows (label: voice) with each label in one voice. */
export const rowsIn = (labels, voice) => Object.fromEntries(labels.map(label => [label, voice]));

/** Sets voice map rows by their label; waits for each row (ST rebuilds the map on a chat or setting change). */
export async function setRows(t, rows) {
    for (const [label, voice] of Object.entries(rows)) {
        const select = t.voiceRow(label);
        await select.waitFor({ timeout: 20000 });
        await select.selectOption(voice);
    }
    await t.page.waitForTimeout(500);
}

/** The last message narrated; true once its own request started. */
export async function narrateLast(t) {
    const before = t.sent();
    await t.page.evaluate(() => [...document.querySelectorAll('#chat .mes')].pop().querySelector('.mes_narrate').click());
    return t.waitFor(() => t.sent() > before, 20000);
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

/** Writes the texts each case sent, for hear.mjs, to <shots>/<name>. */
export function writeTexts(shots, records, name) {
    const file = path.join(shots, name);
    fs.writeFileSync(file, JSON.stringify(records, null, 1) + '\n');
    return file;
}
