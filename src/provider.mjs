// The TTS provider SillyTavern's TTS extension calls (the interface of its
// tts/index.js: settingsHtml, loadSettings, checkReady, onRefreshClick,
// fetchTtsVoiceObjects, getVoice, previewTtsVoice, generateTts, dispose),
// and what the panel shows in each state. ST's functions and the panel come
// in as `deps`, so the tests run it in Node with fakes of both. The server's
// limits are those of the last status check (null while not connected).
import {
    checkVoiceName, getStatus, getVoices, megabytes, normalizeAddress, render, ServerError, uploadVoice,
} from './client.mjs';

export const DEFAULT_ADDRESS = 'http://127.0.0.1:8095';

/**
 * @typedef {object} Panel what src/panel.mjs draws
 * @property {(handlers: {address: string, onAddressChange: (text: string) => void, onUpload: (file: File|null, name: string) => void}) => void} bind
 * @property {(kind: 'checking'|'ok'|'error', text: string) => void} showStatus
 * @property {(mode: 'disconnected'|'needs-large'|'open') => void} showAddVoice
 * @property {(limits: import('./client.mjs').Limits) => void} showLimits the longest voice and name
 * @property {(kind: 'busy'|'ok'|'error', text: string) => void} showUpload
 * @property {() => void} clearUploadInputs
 * @property {() => void} dispose
 */

/**
 * @typedef {object} Deps
 * @property {string} html the panel's markup (settingsHtml)
 * @property {() => Panel} createPanel binds the panel once ST has inserted the markup
 * @property {() => void} saveSettings ST's saveTtsProviderSettings
 * @property {() => Promise<void>} refreshVoiceMap ST's initVoiceMap: rebuilds the per-character voice list
 * @property {(lang: string) => string} previewText ST's getPreviewString
 * @property {(blob: Blob) => Promise<void>} play plays a preview
 * @property {(error: unknown) => void} notify shows an error as a toast
 */

/**
 * The provider class ST instantiates with `new` and no arguments.
 * @param {Deps} deps
 */
export function createProviderClass(deps) {
    return class VibeVoiceTtsProvider {
        settings;
        /** @type {{name: string, voice_id: string}[]} */
        voices = [];
        /** @type {Panel|null} */
        panel = null;
        /** @type {import('./client.mjs').Limits|null} the server's, from the last status check */
        limits = null;
        /** Counts status checks, so an older check's answer never replaces a newer one's. */
        checkSeq = 0;
        uploading = false;

        defaultSettings = { voiceMap: {}, address: DEFAULT_ADDRESS };

        get settingsHtml() {
            return deps.html;
        }

        /** Takes the saved settings (unknown keys dropped), binds the panel and checks the server. */
        async loadSettings(saved) {
            this.settings = { ...this.defaultSettings, voiceMap: {} };
            for (const key of Object.keys(this.defaultSettings)) {
                if (saved && key in saved) this.settings[key] = saved[key];
            }
            this.panel = deps.createPanel();
            this.panel.bind({
                address: this.settings.address,
                onAddressChange: text => this.onAddressChange(text),
                onUpload: (file, name) => this.onUpload(file, name),
            });
            // Not thrown on: ST then still builds the voice list, whose own
            // checkReady tells the user the same.
            await this.checkReady().catch(() => {});
        }

        dispose() {
            this.panel?.dispose();
            this.panel = null;
        }

        /** The newest check, which an overtaken one answers with. */
        latestCheck = null;

        /**
         * Status and voices from the server; the panel shows the result, a
         * failure is also thrown for ST. A check overtaken by a newer one
         * (the address changed meanwhile) settles as the newer one does.
         */
        checkReady() {
            const check = this.runCheck(++this.checkSeq);
            this.latestCheck = check;
            return check;
        }

        async runCheck(seq) {
            this.panel?.showStatus('checking', 'Checking the server...');
            try {
                const address = normalizeAddress(this.settings.address);
                const [status, voices] = await Promise.all([getStatus(address), getVoices(address)]);
                if (seq !== this.checkSeq) return this.latestCheck;
                this.voices = voices;
                this.limits = status.limits;
                this.panel?.showLimits(status.limits);
                const count = `${voices.length} voice${voices.length === 1 ? '' : 's'}`;
                this.panel?.showStatus('ok', `Connected: model ${status.model}, ${count}`);
                this.panel?.showAddVoice(status.uploads ? 'open' : 'needs-large');
            } catch (error) {
                if (seq !== this.checkSeq) return this.latestCheck;
                this.voices = [];
                this.limits = null;
                this.panel?.showStatus('error', `Not connected. ${error}`);
                this.panel?.showAddVoice('disconnected');
                throw error;
            }
        }

        async onRefreshClick() {
            await this.checkReady();
        }

        async fetchTtsVoiceObjects() {
            this.voices = await getVoices(normalizeAddress(this.settings.address));
            return this.voices.map(v => ({ name: v.name, voice_id: v.voice_id, lang: 'en-US' }));
        }

        /** The voice a character's entry names; asked of the server again when not known (added since). */
        async getVoice(name) {
            let match = this.voices.find(v => v.name === name);
            if (!match) {
                await this.fetchTtsVoiceObjects();
                match = this.voices.find(v => v.name === name);
            }
            if (!match) {
                throw new ServerError(`The voice "${name}" is not on the VibeVoice server. Choose another voice for this character in the TTS settings.`);
            }
            return match;
        }

        async generateTts(text, voiceId) {
            return render(normalizeAddress(this.settings.address), text, voiceId, this.limits);
        }

        /** ST does not catch a preview's failure, so it is shown here. */
        async previewTtsVoice(voiceId) {
            try {
                const response = await render(normalizeAddress(this.settings.address), deps.previewText('en-US'), voiceId, this.limits);
                await deps.play(await response.blob());
            } catch (error) {
                deps.notify(error);
            }
        }

        async onAddressChange(text) {
            this.settings.address = text;
            deps.saveSettings();
            try {
                await this.checkReady();
            } catch {
                return; // the panel shows why
            }
            await deps.refreshVoiceMap();
        }

        async onUpload(file, rawName) {
            if (this.uploading) return;
            const name = String(rawName ?? '').trim();
            const limits = this.limits;
            const refusal = !limits ? 'Connect to the server to add a voice.'
                : !file ? 'Choose a WAV file.'
                    : !/\.wav$/i.test(file.name) ? `"${file.name}" is not a WAV file (.wav).`
                        : file.size > limits.requestBytes ? `The file is larger than the server takes (${megabytes(limits.requestBytes)}).`
                            : checkVoiceName(name, limits);
            if (refusal) {
                this.panel?.showUpload('error', refusal);
                return;
            }
            this.uploading = true;
            this.panel?.showUpload('busy', `Adding "${name}"...`);
            try {
                const added = await uploadVoice(normalizeAddress(this.settings.address), file, name, file.name, limits);
                this.panel?.clearUploadInputs();
                this.panel?.showUpload('ok', `Added the voice "${added.name}". Give it to a character in the voice list above.`);
            } catch (error) {
                this.panel?.showUpload('error', String(error));
                return;
            } finally {
                this.uploading = false;
            }
            await this.checkReady().catch(() => {});
            await deps.refreshVoiceMap();
        }
    };
}
