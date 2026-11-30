// The TTS provider SillyTavern's TTS extension calls (the interface of its
// tts/index.js: settingsHtml, loadSettings, checkReady, onRefreshClick,
// fetchTtsVoiceObjects, getVoice, previewTtsVoice, generateTts, dispose),
// and the static stopRender, which index.js calls at each of ST's stops (src/stop.mjs),
// and what the panel shows in each state. ST's functions and the panel come
// in as `deps`, so the tests run it in Node with fakes of both; so does the
// browser's audio decoder, with which Add voice turns a file other than a WAV
// into one (src/audio.mjs). The server's limits are those of the last status
// check (null while not connected).
import {
    checkVoiceName, CONNECT_FIRST, DEFAULT_ADDRESS, getStatus, getVoices, megabytes, normalizeAddress, render, uploadVoice, voiceNotOnServer,
} from './client.mjs';
import { isWav, toVoiceWav } from './audio.mjs';

/** What a cancelled render answers ST: an iterable of no audio. */
const NO_AUDIO = { async *[Symbol.asyncIterator]() {} };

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
 * @property {(bytes: ArrayBuffer) => Promise<import('./audio.mjs').DecodedAudio>} decodeAudio the browser's decodeAudioData at the voice's rate
 */

/**
 * The provider class ST instantiates with `new` and no arguments.
 * @param {Deps} deps
 */
export function createProviderClass(deps) {
    /** The renders in flight, of every instance ST made. */
    const renders = new Set();

    return class VibeVoiceTtsProvider {
        /** Cancels the renders in flight (each of ST's stops, src/stop.mjs); the server stops at the closed connection. */
        static stopRender() {
            for (const controller of renders) controller.abort();
        }

        settings;
        /** @type {{name: string, voice_id: string}[]} */
        voices = [];
        /** @type {Panel|null} */
        panel = null;
        /** @type {import('./client.mjs').Limits|null} the server's, from the last status check */
        limits = null;
        uploading = false;

        defaultSettings = { voiceMap: {}, address: DEFAULT_ADDRESS };

        get settingsHtml() {
            return deps.html;
        }

        /** The saved address as the calls use it; throws the user's error when it is not one. */
        get address() {
            return normalizeAddress(this.settings.address);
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

        /** The newest check: an older check's answer never replaces its, and settles as it does. */
        latestCheck = null;

        /**
         * Status and voices from the server; the panel shows the result, a
         * failure is also thrown for ST. A check overtaken by a newer one
         * (the address changed meanwhile) settles as the newer one does.
         */
        checkReady() {
            let check = null;
            // null while runCheck runs on before its first wait, when nothing can overtake it.
            check = this.runCheck(() => check !== null && check !== this.latestCheck);
            this.latestCheck = check;
            return check;
        }

        async runCheck(overtaken) {
            this.panel?.showStatus('checking', 'Checking the server...');
            try {
                const address = this.address;
                const [status, voices] = await Promise.all([getStatus(address), getVoices(address)]);
                if (overtaken()) return this.latestCheck;
                this.voices = voices;
                this.limits = status.limits;
                this.panel?.showLimits(status.limits);
                const count = `${voices.length} voice${voices.length === 1 ? '' : 's'}`;
                this.panel?.showStatus('ok', `Connected: model ${status.model}, ${count}`);
                this.panel?.showAddVoice(status.uploads ? 'open' : 'needs-large');
            } catch (error) {
                if (overtaken()) return this.latestCheck;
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
            this.voices = await getVoices(this.address);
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
                throw voiceNotOnServer(name);
            }
            return match;
        }

        /**
         * The audio ST queues. Read whole under the render's signal, so Stop or a
         * chat change (stopRender) also cancels a download in progress; then the
         * answer is an iterable of no audio: ST queues nothing and shows no toast;
         * so it is for a text with no letter or digit, which is not sent.
         */
        async generateTts(text, voiceId) {
            // ST's separator between quotes (" ... ") reaches here alone under Multi-voice: nothing to speak, nothing to send.
            if (!/[\p{L}\p{N}]/u.test(text)) return NO_AUDIO;
            const controller = new AbortController();
            renders.add(controller);
            try {
                const response = await render(this.address, text, voiceId, this.limits, controller.signal);
                return new Response(await response.blob());
            } catch (error) {
                if (controller.signal.aborted) return NO_AUDIO;
                throw error;
            } finally {
                renders.delete(controller);
            }
        }

        /** ST does not catch a preview's failure, so it is shown here. */
        async previewTtsVoice(voiceId) {
            try {
                const response = await render(this.address, deps.previewText('en-US'), voiceId, this.limits);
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

        /** Adds the voice: a WAV as it is, another audio file converted to a WAV first. */
        async onUpload(file, rawName) {
            if (this.uploading) return;
            const name = String(rawName ?? '').trim();
            const limits = this.limits;
            const tooLarge = `larger than the server takes (${limits ? megabytes(limits.requestBytes) : ''})`;
            // The size first also caps what the browser decodes.
            const refusal = !limits ? CONNECT_FIRST
                : !file ? 'Choose an audio file.'
                    : file.size > limits.requestBytes ? `The file is ${tooLarge}.`
                        : checkVoiceName(name, limits);
            if (refusal) {
                this.panel?.showUpload('error', refusal);
                return;
            }
            this.uploading = true;
            try {
                // Taken with the limits: a new address typed while converting has not had its limits checked here.
                const address = this.address;
                let wav = file;
                let wavName = file.name;
                if (!isWav(file.name)) {
                    this.panel?.showUpload('busy', `Converting "${file.name}"...`);
                    wav = await toVoiceWav(file, deps.decodeAudio);
                    wavName = `${file.name.replace(/\.[^.]*$/, '')}.wav`;
                    const problem = !wav ? `"${file.name}" cannot be read as audio by this browser; convert it to WAV.`
                        : wav.size > limits.requestBytes ? `As WAV, "${file.name}" is ${tooLarge}; use a shorter clip.` : null;
                    if (problem) {
                        this.panel?.showUpload('error', problem);
                        return;
                    }
                }
                this.panel?.showUpload('busy', `Adding "${name}"...`);
                const added = await uploadVoice(address, wav, name, wavName, limits);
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
