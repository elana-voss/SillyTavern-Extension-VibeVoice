// src/audio.mjs: the WAV encoder byte by byte, and an audio file turned into
// the voice's WAV with a fake of the browser's decoder (decodeAudioData).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, isWav, toVoiceWav, VOICE_RATE } from '../src/audio.mjs';

/** What decodeAudioData gives: an AudioBuffer of these channels. */
const decoded = (rate, ...channels) => ({
    sampleRate: rate,
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: c => Float32Array.from(channels[c]),
});

test('encodeWav: a 16-bit mono PCM WAV at the rate, samples clipped to the 16-bit range', () => {
    const bytes = encodeWav(Float32Array.from([0, 1, -1, 0.5, 2, -2]), 24000);
    const view = new DataView(bytes.buffer);
    const text = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
    assert.equal(bytes.length, 44 + 12);
    assert.deepEqual([text(0, 4), view.getUint32(4, true), text(8, 8)], ['RIFF', 36 + 12, 'WAVEfmt ']);
    const fmt = [view.getUint32(16, true), view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true),
        view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)];
    assert.deepEqual(fmt, [16, 1, 1, 24000, 48000, 2, 16]);
    assert.deepEqual([text(36, 4), view.getUint32(40, true)], ['data', 12]);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => view.getInt16(44 + 2 * i, true)), [0, 32767, -32768, 16384, 32767, -32768]);
});

test('isWav: by the name\'s extension, any case', () => {
    assert.deepEqual(['a.wav', 'B.WAV', 'a.mp3', 'wav', 'a.wav.mp3'].map(isWav), [true, true, false, false, false]);
});

test('toVoiceWav: the file\'s bytes go to the decoder; stereo averaged into one channel at the decoded rate', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.mp3');
    let given = null;
    const wav = await toVoiceWav(file, async bytes => {
        given = new Uint8Array(bytes);
        return decoded(VOICE_RATE, [1, 0, -1], [0, 0, -1]);
    });
    assert.deepEqual([...given], [1, 2, 3]);
    assert.equal(wav.type, 'audio/wav');
    const view = new DataView(await wav.arrayBuffer());
    assert.equal(view.getUint32(24, true), VOICE_RATE);
    assert.deepEqual([0, 1, 2].map(i => view.getInt16(44 + 2 * i, true)), [16384, 0, -32768]);
});

test('toVoiceWav: a file the decoder cannot read answers null', async () => {
    const wav = await toVoiceWav(new File([new Uint8Array(3)], 'a.mp3'), async () => {
        throw new DOMException('Unable to decode audio data', 'EncodingError');
    });
    assert.equal(wav, null);
});

test('toVoiceWav: a decoder that resolves without audio (an old callback-only decodeAudioData) answers null', async () => {
    assert.equal(await toVoiceWav(new File([new Uint8Array(3)], 'a.mp3'), async () => undefined), null);
});
