// An audio file turned into the WAV the server takes as a voice: the
// browser's decoder (Web Audio's decodeAudioData on a context at
// VOICE_RATE, which also resamples) comes in as a function, so the tests run
// this in Node with a fake of it; the channels are averaged into one and
// written as 16-bit PCM. No ST import and no page access.

/** The voice model's sample rate (VibeVoice's audio_io.hpp): what the decoder resamples to. */
export const VOICE_RATE = 24000;

/**
 * @typedef {object} DecodedAudio what decodeAudioData gives (an AudioBuffer)
 * @property {number} sampleRate
 * @property {number} numberOfChannels
 * @property {number} length samples per channel
 * @property {(channel: number) => Float32Array} getChannelData
 */

/** Whether the file name is a WAV's, which is sent as it is. */
export function isWav(fileName) {
    return /\.wav$/i.test(fileName);
}

/**
 * A 16-bit mono PCM WAV of the samples (-1..1, clipped beyond).
 * @param {Float32Array} samples
 * @param {number} rate
 * @returns {Uint8Array}
 */
export function encodeWav(samples, rate) {
    const bytes = new Uint8Array(44 + samples.length * 2);
    const view = new DataView(bytes.buffer);
    const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); // the fmt chunk's size
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // channels
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true); // bytes per second
    view.setUint16(32, 2, true); // bytes per frame
    view.setUint16(34, 16, true); // bits per sample
    text(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i] || 0));
        view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
    }
    return bytes;
}

/** The channels averaged into one. */
function mono(audio) {
    const out = new Float32Array(audio.length);
    for (let c = 0; c < audio.numberOfChannels; c++) {
        const data = audio.getChannelData(c);
        for (let i = 0; i < out.length; i++) out[i] += data[i] / audio.numberOfChannels;
    }
    return out;
}

/**
 * The file as a mono 16-bit WAV at the decoded rate; null when the decoder
 * cannot read it (not audio, or a format this browser does not decode).
 * @param {Blob} file
 * @param {(bytes: ArrayBuffer) => Promise<DecodedAudio>} decode
 * @returns {Promise<Blob|null>}
 */
export async function toVoiceWav(file, decode) {
    try {
        // An old callback-only decodeAudioData resolves to undefined: mono throws, read as not decoded.
        const audio = await decode(await file.arrayBuffer());
        return new Blob([encodeWav(mono(audio), audio.sampleRate)], { type: 'audio/wav' });
    } catch {
        return null; // the caller names the file and asks for a WAV
    }
}
