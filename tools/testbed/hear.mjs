// Hears what the testbed sent: renders each distinct text of a stage's texts
// file (settings05 writes <shots>/settings-texts.json) by the VibeVoice server's
// POST /render in the voice it was sent with, has whisper.cpp's whisper-server
// transcribe it (POST /inference, multipart `file`, response_format=json,
// temperature=0) and flags a render whose heard words do not match the sent ones.
// Words: letters and digits only, case-folded, a digit 0-12 spelt out (Whisper
// writes either). Match share: 2 x the longest common word sequence / (sent words
// + heard words), so a word left out and a word added (the owner's "garbled
// segment") both lower it. Writes hear.tsv and each render's WAV to --out and
// prints at most 10 summary lines; exits 1 when a render is flagged or failed.
// Both servers are started by the caller.
//
// Usage: node tools/testbed/hear.mjs --texts <json> --out <folder>
//   [--server http://127.0.0.1:8095] [--whisper http://127.0.0.1:8179]
//   [--threshold 0.8] [--language auto]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** A text's words: letters and digits only, case-folded, 0-12 as words. */
export function words(text) {
    return (String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(w => (/^\d+$/.test(w) && Number(w) <= 12 ? NUMBERS[Number(w)] : w));
}

/** 2 x the longest common subsequence of the two word lists over their summed length; 1 for two empty lists. */
export function matchShare(sent, heard) {
    if (sent.length + heard.length === 0) return 1;
    let prev = new Array(heard.length + 1).fill(0);
    for (const s of sent) {
        const row = [0];
        for (let j = 0; j < heard.length; j++) row.push(s === heard[j] ? prev[j] + 1 : Math.max(prev[j + 1], row[j]));
        prev = row;
    }
    return (2 * prev[heard.length]) / (sent.length + heard.length);
}

/** The distinct (text, voice) pairs of a texts file, in their first order, with the cases that sent each. */
export function distinct(records) {
    const seen = new Map();
    for (const r of records) {
        const key = `${r.voice}\n${r.text}`;
        if (!seen.has(key)) seen.set(key, { text: r.text, voice: r.voice, cases: [] });
        seen.get(key).cases.push(r.case);
    }
    return [...seen.values()];
}

async function main() {
    const { values: a } = parseArgs({
        options: {
            texts: { type: 'string' }, out: { type: 'string' }, server: { type: 'string', default: 'http://127.0.0.1:8095' },
            whisper: { type: 'string', default: 'http://127.0.0.1:8179' }, threshold: { type: 'string', default: '0.8' },
            language: { type: 'string', default: 'auto' },
        },
    });
    const threshold = Number(a.threshold);
    if (!a.texts || !a.out || !(threshold > 0 && threshold <= 1)) {
        console.error('Usage: node tools/testbed/hear.mjs --texts <json> --out <folder> [--server <url>] [--whisper <url>] [--threshold 0.8] [--language auto]');
        process.exit(2);
    }
    fs.mkdirSync(a.out, { recursive: true });
    const items = distinct(JSON.parse(fs.readFileSync(a.texts, 'utf8')));
    const rows = [['n', 'share', 'flag', 'voice', 'cases', 'sent', 'heard'].join('\t')];
    const flagged = [];
    for (const [i, item] of items.entries()) {
        const n = String(i + 1).padStart(2, '0');
        let heard = '';
        let error = '';
        try {
            const r = await fetch(`${a.server}/render`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: item.text, voice: item.voice }),
            });
            if (!r.ok) throw new Error(`render: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
            const wav = Buffer.from(await r.arrayBuffer());
            fs.writeFileSync(path.join(a.out, `${n}.wav`), wav);
            const form = new FormData();
            form.append('file', new Blob([wav], { type: 'audio/wav' }), `${n}.wav`);
            form.append('response_format', 'json');
            form.append('temperature', '0');
            form.append('language', a.language);
            const w = await fetch(`${a.whisper}/inference`, { method: 'POST', body: form });
            if (!w.ok) throw new Error(`whisper: HTTP ${w.status} ${(await w.text()).slice(0, 120)}`);
            heard = String((await w.json()).text ?? '').trim();
        } catch (e) {
            error = String(e?.message ?? e);
        }
        const share = error ? 0 : matchShare(words(item.text), words(heard));
        const flag = error ? 'ERROR' : share < threshold ? 'FLAG' : 'ok';
        if (flag !== 'ok') flagged.push(`${n} ${flag} ${share.toFixed(2)} sent=${JSON.stringify(item.text.slice(0, 50))} ${error || `heard=${JSON.stringify(heard.slice(0, 50))}`}`);
        rows.push([n, share.toFixed(3), flag, item.voice, item.cases.join(','), item.text, error || heard].map(c => String(c).replace(/[\t\n]/g, ' ')).join('\t'));
    }
    const table = path.join(a.out, 'hear.tsv');
    fs.writeFileSync(table, rows.join('\n') + '\n');
    console.log(`${items.length} distinct texts heard, ${flagged.length} flagged or failed (threshold ${threshold})`);
    for (const line of flagged.slice(0, 8)) console.log(line);
    if (flagged.length > 8) console.log(`... ${flagged.length - 8} more in the table`);
    console.log(`table: ${table}`);
    process.exit(flagged.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
