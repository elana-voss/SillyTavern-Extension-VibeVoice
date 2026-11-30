// The VibeVoice panel inside ST's TTS settings: Server address, Status and
// Add voice (an audio file, a name, Upload). It only draws what the provider
// (src/provider.mjs) tells it, the server's limits from its status included,
// and passes the user's input back; its fixed texts come from src/client.mjs.
import { CONNECT_FIRST } from './client.mjs';

/** How long typing in the address field pauses before the address is used. */
const ADDRESS_PAUSE_MS = 800;

export const PANEL_HTML = `
<div id="vibevoice_tts_panel" class="vibevoice-tts">
    <label for="vibevoice_tts_address">Server address</label>
    <input id="vibevoice_tts_address" type="url" class="text_pole" autocomplete="off" spellcheck="false">
    <small class="vibevoice-tts-hint">Where the VibeVoice server runs. In a phone's browser, use the computer's network address instead of 127.0.0.1.</small>
    <div class="vibevoice-tts-status">Status: <span id="vibevoice_tts_status" role="status" aria-live="polite"></span></div>
    <h4>Add voice</h4>
    <div id="vibevoice_tts_add_note" class="vibevoice-tts-hint"></div>
    <div id="vibevoice_tts_add_form" class="vibevoice-tts-add">
        <div id="vibevoice_tts_file_hint">Audio file: a few seconds of one person speaking</div>
        <div class="vibevoice-tts-file">
            <label id="vibevoice_tts_choose" for="vibevoice_tts_file" class="menu_button" role="button" tabindex="0" aria-describedby="vibevoice_tts_file_hint">Choose audio file</label>
            <span id="vibevoice_tts_file_name"></span>
        </div>
        <input id="vibevoice_tts_file" type="file" accept="audio/*,.wav,.mp3,.ogg,.oga,.opus,.flac,.m4a,.aac,.webm" hidden>
        <label for="vibevoice_tts_name">Name: letters, digits, spaces, - and _</label>
        <input id="vibevoice_tts_name" type="text" class="text_pole" autocomplete="off" spellcheck="false">
        <button id="vibevoice_tts_upload" type="button" class="menu_button">Upload</button>
        <div id="vibevoice_tts_upload_result" role="status" aria-live="polite"></div>
    </div>
</div>`;

const ADD_NOTES = {
    disconnected: CONNECT_FIRST,
    'needs-large': 'Adding a voice needs the 1.5B model; this server runs the 0.5B, which has only its two built-in voices. Set model=1.5B in the server\'s settings.txt and start it again.',
    open: 'The new voice can then be given to characters in the voice list above.',
};

/**
 * Binds the panel ST has inserted into the page.
 * @param {Document} doc
 * @returns {import('./provider.mjs').Panel}
 */
export function createPanel(doc = document) {
    const $ = id => /** @type {HTMLElement & HTMLInputElement} */ (doc.getElementById(id));
    const address = $('vibevoice_tts_address');
    const file = $('vibevoice_tts_file');
    const name = $('vibevoice_tts_name');
    const upload = $('vibevoice_tts_upload');
    const status = $('vibevoice_tts_status');
    const result = $('vibevoice_tts_upload_result');
    let timer = 0;
    let handlers = null;

    const onAddressInput = () => {
        clearTimeout(timer);
        timer = setTimeout(() => handlers?.onAddressChange(address.value), ADDRESS_PAUSE_MS);
    };
    const onUploadClick = () => handlers?.onUpload(file.files?.[0] ?? null, name.value);
    const onNameKey = event => {
        if (event.key === 'Enter') onUploadClick();
    };
    // ST hides every file input; its label, styled as a button, opens the picker.
    const choose = $('vibevoice_tts_choose');
    const fileName = $('vibevoice_tts_file_name');
    const onFileChange = () => { fileName.textContent = file.files?.[0]?.name ?? ''; };
    const onChooseKey = event => {
        if ((event.key === 'Enter' || event.key === ' ') && !file.disabled) {
            event.preventDefault();
            file.click();
        }
    };

    return {
        bind(h) {
            handlers = h;
            address.value = h.address;
            address.addEventListener('input', onAddressInput);
            upload.addEventListener('click', onUploadClick);
            name.addEventListener('keydown', onNameKey);
            file.addEventListener('change', onFileChange);
            choose.addEventListener('keydown', onChooseKey);
        },
        showStatus(kind, text) {
            status.textContent = text;
            status.className = `vibevoice-tts-${kind}`;
        },
        showAddVoice(mode) {
            $('vibevoice_tts_add_note').textContent = ADD_NOTES[mode];
            $('vibevoice_tts_add_form').hidden = mode !== 'open';
        },
        showLimits(limits) {
            $('vibevoice_tts_file_hint').textContent =
                `Audio file: a few seconds of one person speaking, at most ${limits.voiceSeconds} seconds`;
            name.maxLength = limits.nameChars;
        },
        showUpload(kind, text) {
            const busy = kind === 'busy';
            for (const el of [file, name, upload]) el.disabled = busy;
            choose.classList.toggle('disabled', busy);
            upload.textContent = busy ? 'Uploading...' : 'Upload';
            result.textContent = text;
            result.className = `vibevoice-tts-${kind}`;
        },
        clearUploadInputs() {
            file.value = '';
            fileName.textContent = '';
            name.value = '';
        },
        dispose() {
            clearTimeout(timer);
            address.removeEventListener('input', onAddressInput);
            upload.removeEventListener('click', onUploadClick);
            name.removeEventListener('keydown', onNameKey);
            file.removeEventListener('change', onFileChange);
            choose.removeEventListener('keydown', onChooseKey);
            handlers = null;
        },
    };
}
