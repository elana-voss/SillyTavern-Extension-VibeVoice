// Cancel at ST's every stop: ST's resetTtsPlayback empties the src of its
// audio element #tts_audio (Stop, Narrate, Narrate all, /speak, a swipe, a
// deleted message, a chat change); an empty src stops the render, the next
// part's audio does not, and the watch is attached once, also when the
// element appears only after the extension loads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchStop } from '../src/stop.mjs';

/** A MutationObserver stand-in: records each observe call; fire() runs the callback. */
function fakeObserverClass() {
    const all = [];
    class FakeObserver {
        constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; all.push(this); }
        observe(target, options) { this.targets.push({ target, options }); }
        disconnect() { this.disconnected = true; }
        fire(records) { this.callback(records, this); }
    }
    return { FakeObserver, all };
}

function fakeAudio(src) {
    return { id: 'tts_audio', attr: src, getAttribute(name) { return name === 'src' ? this.attr : null; } };
}

function fakeRoot(audio) {
    return { body: {}, audio, getElementById(id) { return id === 'tts_audio' ? this.audio : null; } };
}

test('an emptied src stops the render, the next audio does not', () => {
    const { FakeObserver, all } = fakeObserverClass();
    const audio = fakeAudio('blob:a');
    let stops = 0;
    watchStop(fakeRoot(audio), FakeObserver, () => { stops += 1; });
    assert.equal(all.length, 1);
    assert.equal(all[0].targets[0].target, audio);
    audio.attr = 'blob:b';
    all[0].fire([{ oldValue: 'blob:a' }]);
    assert.equal(stops, 0);
    audio.attr = '';
    all[0].fire([{ oldValue: 'blob:b' }]);
    assert.equal(stops, 1);
});

test('src emptied and set again within one task still stops the render', () => {
    const { FakeObserver, all } = fakeObserverClass();
    const audio = fakeAudio('/sounds/silence.mp3');
    let stops = 0;
    watchStop(fakeRoot(audio), FakeObserver, () => { stops += 1; });
    all[0].fire([{ oldValue: 'blob:a' }, { oldValue: '' }]);
    assert.equal(stops, 1);
});

test('an element that appears later is watched once', () => {
    const { FakeObserver, all } = fakeObserverClass();
    const root = fakeRoot(null);
    let stops = 0;
    watchStop(root, FakeObserver, () => { stops += 1; });
    assert.equal(all.length, 1);
    assert.equal(all[0].targets[0].target, root.body);
    all[0].fire([]);
    assert.equal(all.length, 1);
    root.audio = fakeAudio('');
    all[0].fire([]);
    all[0].fire([]);
    assert.equal(all[0].disconnected, true);
    assert.equal(all.length, 2);
    assert.equal(all[1].targets.length, 1);
    assert.equal(all[1].targets[0].target, root.audio);
    all[1].fire([{ oldValue: 'blob:a' }]);
    assert.equal(stops, 1);
});
