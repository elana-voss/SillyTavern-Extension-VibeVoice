// The VibeVoice server's HTTP API (SillyTavern-External-VibeVoice, README
// "HTTP API"), called from the browser: GET /status, GET /voices, POST
// /render, POST /voices. Each failure becomes a ServerError whose message
// tells the user what happened and what to do; no ST import, so the tests
// run it in Node against tests/fake-server.mjs (branch tests). The server's
// limits (largest request, waiting renders, longest voice, longest name)
// come from its /status as Limits, so no number of the server is written
// here.

/** An error whose text is shown to the user as is (ST prints `String(error)`). */
export class ServerError extends Error {
    toString() {
        return this.message;
    }
}

/**
 * @typedef {object} Limits the server's, from GET /status
 * @property {number} requestBytes the largest request (an uploaded WAV) it takes
 * @property {number} waitingRenders how many renders may wait while one runs
 * @property {number} voiceSeconds the longest WAV it takes as a voice
 * @property {number} nameChars the longest voice name
 */

/** A size in bytes as the user reads it, in MB. */
export function megabytes(bytes) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** The address the extension starts with, and the example its messages give. */
export const DEFAULT_ADDRESS = 'http://127.0.0.1:8095';

/** What the panel and an upload say while no server is connected. */
export const CONNECT_FIRST = 'Connect to the server to add a voice.';

/** How long /status and /voices may take before the user is told. */
export const CHECK_TIMEOUT_MS = 10000;

/**
 * The address as the calls use it: trimmed, without a trailing slash.
 * @param {string} text the Server address field
 * @returns {string}
 */
export function normalizeAddress(text) {
    const trimmed = String(text ?? '').trim().replace(/\/+$/, '');
    if (!trimmed) throw new ServerError(`Enter the server address, for example ${DEFAULT_ADDRESS}.`);
    let url;
    try {
        url = new URL(trimmed);
    } catch {
        url = null;
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || !url.host) {
        throw new ServerError(`The server address "${trimmed}" is not a web address: it starts with http:// (for example ${DEFAULT_ADDRESS}).`);
    }
    return trimmed;
}

/** The error for a voice the server does not have (removed, or a typo in a character's entry). */
export function voiceNotOnServer(name) {
    return new ServerError(`The voice "${name}" is not on the VibeVoice server. Choose another voice for this character in the TTS settings.`);
}

/**
 * Why a voice name is refused, or null when the server takes it (its
 * Windows device names, such as CON, the server refuses with its reason).
 * @param {string} name
 * @param {Limits} limits
 * @returns {string|null}
 */
export function checkVoiceName(name, limits) {
    if (!name) return 'Enter a name for the voice.';
    if (name.length > limits.nameChars) return `A voice name has at most ${limits.nameChars} characters.`;
    if (!/^[A-Za-z0-9 _-]+$/.test(name)) return 'A voice name holds only ASCII letters, digits, spaces, - and _.';
    return null;
}

/**
 * GET /status.
 * @param {string} address
 * @param {number} [timeoutMs]
 * @returns {Promise<{model: string, voices: number, uploads: boolean, limits: Limits}>}
 */
export async function getStatus(address, timeoutMs = CHECK_TIMEOUT_MS) {
    const body = await getJson(address, '/status', timeoutMs);
    const limitFields = ['max_request_bytes', 'max_waiting_renders', 'max_voice_seconds', 'max_name_chars'];
    if (!body || typeof body.model !== 'string' || typeof body.voices !== 'number' || typeof body.uploads !== 'boolean'
        || !limitFields.every(f => typeof body[f] === 'number')) {
        throw notVibeVoice(address);
    }
    return {
        model: body.model,
        voices: body.voices,
        uploads: body.uploads,
        limits: {
            requestBytes: body.max_request_bytes,
            waitingRenders: body.max_waiting_renders,
            voiceSeconds: body.max_voice_seconds,
            nameChars: body.max_name_chars,
        },
    };
}

/**
 * GET /voices.
 * @param {string} address
 * @param {number} [timeoutMs]
 * @returns {Promise<{name: string, voice_id: string}[]>}
 */
export async function getVoices(address, timeoutMs = CHECK_TIMEOUT_MS) {
    const body = await getJson(address, '/voices', timeoutMs);
    if (!Array.isArray(body) || !body.every(v => v && typeof v.name === 'string' && typeof v.voice_id === 'string')) {
        throw notVibeVoice(address);
    }
    return body.map(v => ({ name: v.name, voice_id: v.voice_id }));
}

/**
 * POST /render: the WAV of one line, as the Response ST's audio queue reads.
 * No time limit: a long line takes as long as it takes.
 * @param {string} address
 * @param {string} text
 * @param {string} voiceId
 * @param {Limits|null} limits the last status's; null names no number when busy
 * @returns {Promise<Response>}
 */
export async function render(address, text, voiceId, limits, signal) {
    const response = await call(address, '/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceId }),
        signal,
    });
    if (!response.ok) {
        const message = await errorText(response);
        if (response.status === 404 && message?.startsWith('no voice named')) {
            throw voiceNotOnServer(voiceId);
        }
        if (response.status === 503) {
            const holds = limits ? ` It speaks one line at a time and holds up to ${limits.waitingRenders} more.` : '';
            throw new ServerError(`The VibeVoice server is busy with other lines; this one was not spoken.${holds}`);
        }
        throw new ServerError(`The VibeVoice server could not speak this line: ${message ?? `it answered with status ${response.status}`}`);
    }
    const type = response.headers.get('Content-Type') ?? '';
    if (!type.startsWith('audio/')) {
        throw new ServerError(`The program at ${address} answered with ${type || 'no type'}, not audio: it is not a VibeVoice server.`);
    }
    return response;
}

/**
 * POST /voices: adds a WAV as a voice under `name`.
 * @param {string} address
 * @param {Blob} file
 * @param {string} name already checked by checkVoiceName
 * @param {string} fileName
 * @param {Limits} limits the last status's
 * @returns {Promise<{name: string, voice_id: string}>}
 */
export async function uploadVoice(address, file, name, fileName, limits) {
    const form = new FormData();
    form.append('name', name);
    form.append('file', file, fileName);
    const response = await call(address, '/voices', { method: 'POST', body: form });
    if (!response.ok) {
        const message = await errorText(response);
        if (response.status === 409) throw new ServerError(`A voice named "${name}" exists; choose another name.`);
        if (response.status === 413) throw new ServerError(`The voice was not added: the file is larger than the server takes (${megabytes(limits.requestBytes)}).`);
        throw new ServerError(`The voice was not added: ${message ?? `the server answered with status ${response.status}`}`);
    }
    const body = await response.json().catch(() => null);
    if (!body || typeof body.name !== 'string' || typeof body.voice_id !== 'string') throw notVibeVoice(address);
    return { name: body.name, voice_id: body.voice_id };
}

function notVibeVoice(address) {
    return new ServerError(`The program at ${address} is not a VibeVoice server. Check the Server address.`);
}

/** A signal aborted with a TimeoutError after `ms`; built by hand where the browser lacks AbortSignal.timeout. */
function timeoutSignal(ms) {
    if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('The time limit passed.', 'TimeoutError')), ms);
    return controller.signal;
}

/** fetch, with a network failure or a time limit told in the user's words; the caller's abort passes through. */
async function call(address, path, init, timeoutMs = 0) {
    const signal = timeoutMs ? timeoutSignal(timeoutMs) : undefined;
    try {
        return await fetch(address + path, signal ? { ...init, signal } : init);
    } catch (e) {
        if (e?.name === 'AbortError') throw e;
        if (e?.name === 'TimeoutError') {
            throw new ServerError(`The VibeVoice server at ${address} did not answer within ${timeoutMs / 1000} seconds. A server just started may still be loading its model: its window says when it is ready.`);
        }
        // fetch says only "failed": refused, wrong address, blocked or broken off.
        throw new ServerError(`Could not reach the VibeVoice server at ${address}. Check that it runs (its window is open) and that the Server address is right.`);
    }
}

async function getJson(address, path, timeoutMs) {
    const response = await call(address, path, { method: 'GET' }, timeoutMs);
    if (!response.ok) {
        const message = await errorText(response);
        throw new ServerError(`The server at ${address} answered with status ${response.status}${message ? `: ${message}` : ''}. Check the Server address.`);
    }
    try {
        return await response.json();
    } catch {
        throw notVibeVoice(address);
    }
}

/** The server's {"error": "..."} text, or null when the body holds none. */
async function errorText(response) {
    try {
        const body = await response.json();
        return typeof body?.error === 'string' ? body.error : null;
    } catch {
        return null;
    }
}
