// The preview player: a preview cut off by the next one is not reported as
// an error, and every preview's object URL is freed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer } from '../src/player.mjs';

/** An audio element whose play() stays pending until ended, and is rejected with AbortError by pause(). */
function fakeAudio() {
    const audio = {
        src: '', onended: null, pending: null,
        play() {
            return new Promise((resolve, reject) => { audio.pending = { resolve, reject }; });
        },
        pause() {
            if (audio.pending) audio.pending.reject(Object.assign(new Error('The play() request was interrupted by a call to pause().'), { name: 'AbortError' }));
            audio.pending = null;
        },
        end() {
            audio.pending?.resolve();
            audio.pending = null;
            audio.onended?.();
        },
    };
    return audio;
}

test('a preview cut off by the next one resolves without error, and both URLs are freed', async () => {
    const audio = fakeAudio();
    const made = [];
    const freed = [];
    const play = createPlayer(audio, {
        createObjectURL: () => { made.push(`blob:${made.length}`); return made.at(-1); },
        revokeObjectURL: url => freed.push(url),
    });
    const first = play(new Blob(['a']));
    const second = play(new Blob(['b']));
    await assert.doesNotReject(first);
    audio.end();
    await second;
    assert.deepEqual(freed, ['blob:0', 'blob:1']);
});

test('a play() refused for another reason is still thrown', async () => {
    const audio = fakeAudio();
    audio.play = () => Promise.reject(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }));
    const play = createPlayer(audio, { createObjectURL: () => 'blob:0', revokeObjectURL: () => {} });
    await assert.rejects(play(new Blob(['a'])), /not allowed/);
});
