// The server client against the fake server: each answer and each way the
// server or the network fails, with what the user is then told.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { startFake, silentWav } from './fake-server.mjs';
import {
    checkVoiceName, getStatus, getVoices, normalizeAddress, render, uploadVoice,
} from '../src/client.mjs';

/** The fake's limits as getStatus gives them. */
const limits = { requestBytes: 2 * 1024 * 1024, waitingRenders: 2, voiceSeconds: 30, nameChars: 20 };

let fake;
before(async () => { fake = await startFake(); });
after(async () => { await fake.close(); });
beforeEach(() => {
    fake.state.mode = 'ok';
    fake.state.model = '1.5B';
    fake.state.voices = [{ name: 'VCTK-p225-woman', voice_id: 'VCTK-p225-woman' }];
    fake.requests.length = 0;
});

/** The message a call fails with, or null. */
async function failure(promise) {
    try {
        await promise;
        return null;
    } catch (e) {
        return String(e);
    }
}

test('an address is trimmed and loses its trailing slash; one that is not http(s) is refused', () => {
    assert.equal(normalizeAddress(' http://192.168.1.5:8095/ '), 'http://192.168.1.5:8095');
    assert.throws(() => normalizeAddress('127.0.0.1:8095'), /starts with http:\/\//);
    assert.throws(() => normalizeAddress(''), /Enter the server address/);
});

test('status, voices, render and upload answered as the server does', async () => {
    assert.deepEqual(await getStatus(fake.address), { model: '1.5B', voices: 1, uploads: true, limits });
    assert.deepEqual(await getVoices(fake.address), [{ name: 'VCTK-p225-woman', voice_id: 'VCTK-p225-woman' }]);
    const response = await render(fake.address, 'Hello.', 'VCTK-p225-woman');
    assert.equal((await response.blob()).type, 'audio/wav');
    assert.deepEqual(JSON.parse(fake.requests.at(-1).body.toString()), { text: 'Hello.', voice: 'VCTK-p225-woman' });
    const added = await uploadVoice(fake.address, new Blob([silentWav()], { type: 'audio/wav' }), 'My voice', 'a.wav');
    assert.deepEqual(added, { name: 'My voice', voice_id: 'My voice' });
});

test('no server at the address: told to start it or check the address', async () => {
    const message = await failure(getStatus('http://127.0.0.1:1'));
    assert.match(message, /Could not reach the VibeVoice server at http:\/\/127\.0\.0\.1:1\. Check that it runs/);
});

test('the connection breaks: the same words, as fetch cannot tell the two apart', async () => {
    fake.state.mode = 'drop';
    assert.match(await failure(render(fake.address, 'Hi.', 'x')), /Could not reach the VibeVoice server/);
});

test('a render aborted by its signal rejects with the AbortError, not the server words', async () => {
    Object.assign(fake.state, { mode: 'hold', holding: false });
    const controller = new AbortController();
    const pending = render(fake.address, 'Hi.', 'VCTK-p225-woman', limits, controller.signal);
    for (let i = 0; i < 200 && !fake.state.holding; i++) await new Promise(r => setTimeout(r, 10));
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
});

test('no answer in time: told it may still be loading its model', async () => {
    fake.state.mode = 'hang';
    const message = await failure(getStatus(fake.address, 200));
    assert.match(message, /did not answer within 0\.2 seconds\. A server just started may still be loading its model/);
});

test('another program on the port: told it is not a VibeVoice server', async () => {
    fake.state.mode = 'not-json';
    assert.match(await failure(getStatus(fake.address)), /is not a VibeVoice server/);
    fake.state.mode = 'bad-shape';
    assert.match(await failure(getStatus(fake.address)), /is not a VibeVoice server/);
    assert.match(await failure(getVoices(fake.address)), /is not a VibeVoice server/);
    fake.state.mode = 'not-audio';
    assert.match(await failure(render(fake.address, 'Hi.', 'VCTK-p225-woman')), /answered with text\/plain, not audio/);
});

test('a voice no longer on the server: told to choose another', async () => {
    assert.match(await failure(render(fake.address, 'Hi.', 'Gone')),
        /The voice "Gone" is not on the VibeVoice server\. Choose another voice for this character/);
});

test('busy (503): told the line was not spoken and why', async () => {
    Object.assign(fake.state, { mode: 'refuse', status: 503, message: 'the server is busy' });
    assert.match(await failure(render(fake.address, 'Hi.', 'x', limits)),
        /busy with other lines; this one was not spoken\. It speaks one line at a time and holds up to 2 more\./);
});

test('a render that fails on the server (500): its reason is shown', async () => {
    Object.assign(fake.state, { mode: 'refuse', status: 500, message: 'out of graphics memory' });
    assert.equal(await failure(render(fake.address, 'Hi.', 'x')),
        'The VibeVoice server could not speak this line: out of graphics memory');
});

test('an upload refused: a taken name (409), a bad file (400) and a file too large (413)', async () => {
    const wav = new Blob([silentWav()], { type: 'audio/wav' });
    Object.assign(fake.state, { mode: 'refuse', status: 409, message: 'a voice of that name exists' });
    assert.match(await failure(uploadVoice(fake.address, wav, 'Bob', 'b.wav')), /A voice named "Bob" exists; choose another name/);
    Object.assign(fake.state, { status: 400, message: 'the WAV file is longer than 60 seconds' });
    assert.equal(await failure(uploadVoice(fake.address, wav, 'Bob', 'b.wav')),
        'The voice was not added: the WAV file is longer than 60 seconds');
    Object.assign(fake.state, { status: 413, message: 'too large' });
    assert.match(await failure(uploadVoice(fake.address, wav, 'Bob', 'b.wav', limits)), /larger than the server takes \(2 MB\)/);
});

test('an error answer without the JSON message: its status is named', async () => {
    fake.state.mode = 'refuse';
    fake.state.status = 502;
    fake.state.message = undefined;
    assert.match(await failure(getStatus(fake.address)), /answered with status 502/);
});

test('voice names: ASCII letters, digits, space, - and _, 1 to the longest name the status gives', () => {
    assert.equal(checkVoiceName('Alice_2 - calm', limits), null);
    assert.match(checkVoiceName('', limits), /Enter a name/);
    assert.match(checkVoiceName('Zoë', limits), /only ASCII letters/);
    assert.equal(checkVoiceName('a'.repeat(20), limits), null);
    assert.match(checkVoiceName('a'.repeat(21), limits), /at most 20 characters/);
});

test('a browser without AbortSignal.timeout is still told the server did not answer in time', async () => {
    fake.state.mode = 'hang';
    const original = AbortSignal.timeout;
    AbortSignal.timeout = undefined;
    try {
        assert.match(await failure(getStatus(fake.address, 50)), /did not answer within 0\.05 seconds/);
    } finally {
        AbortSignal.timeout = original;
    }
});
