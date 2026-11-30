// SillyTavern-Extension-VibeVoice: registers VibeVoice as a provider of ST's
// TTS extension (Extensions, TTS, Select TTS Provider). This file only wires
// ST's functions into src/provider.mjs; the server calls are src/client.mjs,
// the panel src/panel.mjs, the preview player src/player.mjs, the conversion
// of an added voice's audio file to a WAV src/audio.mjs. Loaded after
// the TTS extension (manifest loading_order), which then loads the provider
// if it was the one chosen. ST tells a provider of no Stop: src/stop.mjs
// cancels the render in flight at each of ST's stops (Stop, Narrate, Narrate
// all, /speak, a swipe, a deleted message, a chat change), seen as ST's audio
// element's src emptied.
import { getPreviewString, initVoiceMap, registerTtsProvider, saveTtsProviderSettings } from '../../tts/index.js';
import { VOICE_RATE } from './src/audio.mjs';
import { createPanel, PANEL_HTML } from './src/panel.mjs';
import { createPlayer } from './src/player.mjs';
import { createProviderClass } from './src/provider.mjs';
import { watchStop } from './src/stop.mjs';

const play = createPlayer(document.createElement('audio'), URL);

const Provider = createProviderClass({
    html: PANEL_HTML,
    createPanel: () => createPanel(document),
    saveSettings: saveTtsProviderSettings,
    refreshVoiceMap: () => initVoiceMap(),
    previewText: getPreviewString,
    play,
    notify: error => toastr.error(String(error)),
    // decodeAudioData resamples to its context's rate; the context renders nothing.
    decodeAudio: bytes => new OfflineAudioContext(1, 1, VOICE_RATE).decodeAudioData(bytes),
});
registerTtsProvider('VibeVoice', Provider);
watchStop(document, MutationObserver, () => Provider.stopRender());
