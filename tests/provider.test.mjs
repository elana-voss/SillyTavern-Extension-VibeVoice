// The provider as ST calls it, against the fake server, with a fake panel
// and fakes of ST's functions: what the panel and ST show in each state.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { startFake, silentWav } from './fake-server.mjs';
import { createProviderClass } from '../src/provider.mjs';
import { DEFAULT_ADDRESS } from '../src/client.mjs';

let fake;
before(async () => { fake = await startFake(); });
after(async () => { await fake.close(); });

/** What the fake decoder gives: an AudioBuffer of 24 kHz stereo, `seconds` long. */
const stereo = seconds => {
    const left = new Float32Array(Math.round(seconds * 24000)).fill(0.5);
    return { sampleRate: 24000, numberOfChannels: 2, length: left.length, getChannelData: c => (c ? new Float32Array(left.length) : left) };
};

/**
 * A provider with a panel that records what it was told to show; `decode`
 * fakes the browser's decodeAudioData (by default one second of stereo).
 */
function make(decode = async () => stereo(1)) {
    const seen = { status: [], add: [], upload: [], cleared: 0, saved: 0, refreshed: 0, notified: [], played: [], decoded: 0 };
    const panel = {
        bind: h => { seen.handlers = h; },
        showStatus: (kind, text) => seen.status.push([kind, text]),
        showAddVoice: mode => seen.add.push(mode),
        showLimits: limits => { seen.limits = limits; },
        showUpload: (kind, text) => seen.upload.push([kind, text]),
        clearUploadInputs: () => { seen.cleared++; },
        dispose: () => {},
    };
    const Provider = createProviderClass({
        html: '<div></div>',
        createPanel: () => panel,
        saveSettings: () => { seen.saved++; },
        refreshVoiceMap: async () => { seen.refreshed++; },
        previewText: () => 'Preview.',
        play: async blob => { seen.played.push(blob); },
        notify: e => seen.notified.push(String(e)),
        decodeAudio: bytes => { seen.decoded++; return decode(bytes); },
    });
    return { Provider, provider: new Provider(), seen };
}

beforeEach(() => {
    fake.state.mode = 'ok';
    fake.state.model = '1.5B';
    fake.state.voices = [{ name: 'VCTK-p225-woman', voice_id: 'VCTK-p225-woman' }];
});

const wavFile = (name = 'a.wav') => new File([silentWav()], name, { type: 'audio/wav' });

test('first use: the default address, an unknown saved key dropped', async () => {
    const { provider } = make();
    await provider.loadSettings({ stray: 1 });
    assert.deepEqual(provider.settings, { voiceMap: {}, address: DEFAULT_ADDRESS });
});

test('connected to the 1.5B: status names model and voice count, Add voice open', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address, voiceMap: { Alice: 'VCTK-p225-woman' } });
    assert.deepEqual(seen.status.at(-1), ['ok', 'Connected: model 1.5B, 1 voice']);
    assert.equal(seen.add.at(-1), 'open');
    assert.deepEqual(seen.limits, { requestBytes: 2 * 1024 * 1024, waitingRenders: 2, voiceSeconds: 30, nameChars: 20 });
    assert.equal(seen.handlers.address, fake.address);
});

test('connected to the 0.5B: Add voice says it needs the 1.5B', async () => {
    fake.state.model = '0.5B';
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    assert.equal(seen.add.at(-1), 'needs-large');
});

test('no server: loadSettings still completes, the panel says why, checkReady throws it for ST', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: 'http://127.0.0.1:1' });
    assert.equal(seen.status.at(-1)[0], 'error');
    assert.match(seen.status.at(-1)[1], /^Not connected\. Could not reach the VibeVoice server/);
    assert.equal(seen.add.at(-1), 'disconnected');
    await assert.rejects(provider.checkReady(), /Could not reach/);
});

test('voices for ST\'s list; getVoice finds one added since and refuses one that is gone', async () => {
    const { provider } = make();
    await provider.loadSettings({ address: fake.address });
    assert.deepEqual(await provider.fetchTtsVoiceObjects(),
        [{ name: 'VCTK-p225-woman', voice_id: 'VCTK-p225-woman', lang: 'en-US' }]);
    fake.state.voices.push({ name: 'New', voice_id: 'New' });
    assert.equal((await provider.getVoice('New')).voice_id, 'New');
    await assert.rejects(provider.getVoice('Gone'), /The voice "Gone" is not on the VibeVoice server/);
});

test('generateTts answers the audio Response ST queues', async () => {
    const { provider } = make();
    await provider.loadSettings({ address: fake.address });
    const response = await provider.generateTts('Hello.', 'VCTK-p225-woman');
    assert.equal((await response.blob()).type, 'audio/wav');
});

test('generateTts sends no text without a letter or digit (the " ... " ST puts between quotes): no audio, no request', async () => {
    const { provider } = make();
    await provider.loadSettings({ address: fake.address });
    const before = fake.state.renderRequests;
    for (const text of [' ... ', '.', '—', '!?', '']) {
        const chunks = [];
        for await (const chunk of await provider.generateTts(text, 'VCTK-p225-woman')) chunks.push(chunk);
        assert.deepEqual(chunks, [], JSON.stringify(text));
    }
    assert.equal(fake.state.renderRequests, before);
    assert.equal((await (await provider.generateTts('2.', 'VCTK-p225-woman')).blob()).type, 'audio/wav');
});

/** Waits until `check` holds, 2 s at most. */
async function until(check) {
    for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(check(), 'the fake never got there');
}

test('Stop or a chat change cancels the render in flight: nothing queued, no toast, the connection closed', async () => {
    const { Provider, provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    Object.assign(fake.state, { mode: 'hold', holding: false, renderClosed: false });
    const pending = provider.generateTts('Hi.', 'VCTK-p225-woman');
    await until(() => fake.state.holding);
    Provider.stopRender();
    const chunks = [];
    for await (const chunk of await pending) chunks.push(chunk);
    assert.deepEqual(chunks, []);
    assert.deepEqual(seen.notified, []);
    await until(() => fake.state.renderClosed);
});

test('after a Stop, a render that fails still throws its reason', async () => {
    const { Provider, provider } = make();
    await provider.loadSettings({ address: fake.address });
    Provider.stopRender();
    fake.state.mode = 'drop';
    await assert.rejects(provider.generateTts('Hi.', 'VCTK-p225-woman'), /Could not reach the VibeVoice server/);
});

test('a preview plays, and its failure is shown as a toast, not thrown', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    await provider.previewTtsVoice('VCTK-p225-woman');
    assert.equal(seen.played.length, 1);
    await provider.previewTtsVoice('Gone');
    assert.match(seen.notified[0], /The voice "Gone" is not on the VibeVoice server/);
});

test('a new address is saved and checked; one that is not a web address is refused before any call', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: 'http://127.0.0.1:1' });
    await provider.onAddressChange('localhost:8095');
    assert.equal(seen.saved, 1);
    assert.match(seen.status.at(-1)[1], /is not a web address/);
    assert.equal(seen.refreshed, 0);
    await provider.onAddressChange(` ${fake.address}/ `);
    assert.deepEqual(seen.status.at(-1), ['ok', 'Connected: model 1.5B, 1 voice']);
    assert.equal(seen.refreshed, 1);
});

test('upload refused at entry: no file, a file (WAV or not) larger or a name longer than the status allows, a bad name', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    await provider.onUpload(null, 'Bob');
    assert.deepEqual(seen.upload.at(-1), ['error', 'Choose an audio file.']);
    for (const name of ['big.wav', 'big.mp3']) {
        await provider.onUpload(new File([new Uint8Array(2 * 1024 * 1024 + 1)], name), 'Bob');
        assert.deepEqual(seen.upload.at(-1), ['error', 'The file is larger than the server takes (2 MB).']);
    }
    assert.equal(seen.decoded, 0);
    await provider.onUpload(wavFile(), 'a'.repeat(21));
    assert.match(seen.upload.at(-1)[1], /at most 20 characters/);
    await provider.onUpload(wavFile(), 'Bob/1');
    assert.match(seen.upload.at(-1)[1], /only ASCII letters/);
    assert.equal(fake.state.voices.length, 1);
});

test('upload: the voice is added, the inputs cleared, status and ST\'s voice list refreshed', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    await provider.onUpload(wavFile(), '  My voice ');
    assert.deepEqual(seen.upload.map(u => u[0]), ['busy', 'ok']);
    assert.match(seen.upload.at(-1)[1], /Added the voice "My voice"/);
    assert.equal(seen.cleared, 1);
    assert.deepEqual(seen.status.at(-1), ['ok', 'Connected: model 1.5B, 2 voices']);
    assert.equal(seen.refreshed, 1);
});

test('upload of a WAV: sent unchanged, nothing decoded', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    await provider.onUpload(wavFile('anna.WAV'), 'Anna');
    const sent = fake.requests.at(-3).body;
    assert.ok(sent.includes(silentWav()) && sent.includes('filename="anna.WAV"'));
    assert.equal(seen.decoded, 0);
    assert.deepEqual(seen.upload.map(u => u[1].split(' ')[0]), ['Adding', 'Added']);
});

test('upload of another audio file: converted to a 24 kHz 16-bit mono WAV, then added', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    await provider.onUpload(new File([new Uint8Array([1, 2, 3])], 'anna.mp3'), 'Anna');
    assert.deepEqual(seen.upload, [
        ['busy', 'Converting "anna.mp3"...'], ['busy', 'Adding "Anna"...'],
        ['ok', 'Added the voice "Anna". Give it to a character in the voice list above.'],
    ]);
    const sent = fake.requests.at(-3).body;
    const wav = sent.subarray(sent.indexOf('RIFF'));
    assert.ok(sent.includes('filename="anna.wav"') && sent.includes('Content-Type: audio/wav'));
    assert.deepEqual([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34), wav.readUInt32LE(40)], [1, 24000, 16, 48000]);
    assert.equal(wav.readInt16LE(44), 8192);
});

test('upload: the address changed while converting: the voice goes to the server whose limits were checked', async () => {
    let provider;
    ({ provider } = make(async () => {
        provider.settings.address = 'http://127.0.0.1:1';
        return stereo(1);
    }));
    await provider.loadSettings({ address: fake.address });
    const before = fake.state.voices.length;
    await provider.onUpload(new File([new Uint8Array(3)], 'anna.mp3'), 'Anna');
    assert.equal(fake.state.voices.length, before + 1);
});

test('upload of a file the browser cannot read: told to convert it to WAV, nothing sent', async () => {
    const { provider, seen } = make(async () => { throw new DOMException('Unable to decode audio data', 'EncodingError'); });
    await provider.loadSettings({ address: fake.address });
    const before = fake.requests.length;
    await provider.onUpload(new File([new Uint8Array(3)], 'anna.m4a'), 'Anna');
    assert.deepEqual(seen.upload.at(-1), ['error', '"anna.m4a" cannot be read as audio by this browser; convert it to WAV.']);
    assert.equal(fake.requests.length, before);
    assert.equal(seen.cleared, 0);
});

test('upload of a file whose WAV is larger than the server takes: refused, nothing sent', async () => {
    const { provider, seen } = make(async () => stereo(44));
    await provider.loadSettings({ address: fake.address });
    const before = fake.requests.length;
    await provider.onUpload(new File([new Uint8Array(3)], 'long.mp3'), 'Anna');
    assert.deepEqual(seen.upload.at(-1), ['error', 'As WAV, "long.mp3" is larger than the server takes (2 MB); use a shorter clip.']);
    assert.equal(fake.requests.length, before);
    assert.equal(provider.uploading, false);
});

test('busy (503): the number of waiting renders the status gives is named', async () => {
    const { provider } = make();
    await provider.loadSettings({ address: fake.address });
    Object.assign(fake.state, { mode: 'refuse', status: 503, message: 'the server is busy' });
    await assert.rejects(provider.generateTts('Hi.', 'VCTK-p225-woman'), /holds up to 2 more/);
});

test('upload refused by the server: its reason shown, nothing cleared', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    Object.assign(fake.state, { mode: 'refuse', status: 409 });
    await provider.onUpload(wavFile(), 'Bob');
    assert.match(seen.upload.at(-1)[1], /A voice named "Bob" exists/);
    assert.equal(seen.cleared, 0);
});

test('a check overtaken by a newer one answers as the newer one: no server, so both reject', async () => {
    const { provider, seen } = make();
    await provider.loadSettings({ address: fake.address });
    const older = provider.checkReady();
    provider.settings.address = 'http://127.0.0.1:1';
    const newer = provider.checkReady();
    await assert.rejects(newer, /Could not reach/);
    await assert.rejects(older, /Could not reach/);
    assert.equal(seen.status.at(-1)[0], 'error');
});
