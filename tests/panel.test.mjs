// The panel (src/panel.mjs) on a fake document: what bind passes back from
// the user's input, what showAddVoice draws, and that dispose lets go of it.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createPanel, PANEL_HTML } from '../src/panel.mjs';
import { CONNECT_FIRST } from '../src/client.mjs';

/** An element with what the panel uses of one: listeners, text, value, flags. */
class FakeElement {
    listeners = {};
    textContent = '';
    value = '';
    hidden = false;
    disabled = false;
    files = null;
    classList = { toggle() {} };
    addEventListener(type, fn) { (this.listeners[type] ??= new Set()).add(fn); }
    removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
    fire(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn(event); }
    listening() { return Object.values(this.listeners).reduce((n, set) => n + set.size, 0); }
    click() {}
}

function fakeDocument() {
    const elements = new Map();
    return {
        elements,
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, new FakeElement());
            return elements.get(id);
        },
    };
}

/** A bound panel and the calls its handlers received. */
function bound() {
    const doc = fakeDocument();
    const calls = { address: [], upload: [] };
    const panel = createPanel(doc);
    panel.bind({
        address: 'http://127.0.0.1:8095',
        onAddressChange: text => calls.address.push(text),
        onUpload: (file, name) => calls.upload.push([file, name]),
    });
    return { el: id => doc.getElementById(id), panel, calls };
}

test('bind fills the address and passes a typed address on after the pause, an upload at once', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { el, calls } = bound();
        assert.equal(el('vibevoice_tts_address').value, 'http://127.0.0.1:8095');
        el('vibevoice_tts_address').value = 'http://10.0.0.2:8095';
        el('vibevoice_tts_address').fire('input');
        el('vibevoice_tts_address').fire('input');
        assert.deepEqual(calls.address, []);
        mock.timers.tick(800);
        assert.deepEqual(calls.address, ['http://10.0.0.2:8095']);

        const clip = { name: 'anna.mp3' };
        el('vibevoice_tts_file').files = [clip];
        el('vibevoice_tts_name').value = 'Anna';
        el('vibevoice_tts_name').fire('keydown', { key: 'Enter' });
        assert.deepEqual(calls.upload, [[clip, 'Anna']]);
    } finally {
        mock.timers.reset();
    }
});

test('Add voice asks for an audio file: the chooser shows audio files, the hint the server\'s longest voice', () => {
    assert.match(PANEL_HTML, />Choose audio file</);
    assert.match(PANEL_HTML, /type="file" accept="audio\/\*,/);
    const { el, panel } = bound();
    panel.showLimits({ voiceSeconds: 60, nameChars: 20 });
    assert.equal(el('vibevoice_tts_file_hint').textContent, 'Audio file: a few seconds of one person speaking, at most 60 seconds');
});

test('showAddVoice shows the form only when uploads are open, with the note for each state', () => {
    const { el, panel } = bound();
    panel.showAddVoice('disconnected');
    assert.equal(el('vibevoice_tts_add_note').textContent, CONNECT_FIRST);
    assert.equal(el('vibevoice_tts_add_form').hidden, true);
    panel.showAddVoice('needs-large');
    assert.match(el('vibevoice_tts_add_note').textContent, /needs the 1\.5B model/);
    assert.equal(el('vibevoice_tts_add_form').hidden, true);
    panel.showAddVoice('open');
    assert.equal(el('vibevoice_tts_add_form').hidden, false);
});

test('dispose removes every listener and drops a typed address still waiting', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { el, panel, calls } = bound();
        el('vibevoice_tts_address').fire('input');
        panel.dispose();
        mock.timers.tick(800);
        assert.deepEqual(calls.address, []);
        const ids = ['vibevoice_tts_address', 'vibevoice_tts_upload', 'vibevoice_tts_name', 'vibevoice_tts_file', 'vibevoice_tts_choose'];
        assert.deepEqual(ids.map(id => el(id).listening()), [0, 0, 0, 0, 0]);
    } finally {
        mock.timers.reset();
    }
});
