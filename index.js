// SillyTavern-Extension-VibeVoice: registers VibeVoice as a provider of ST's
// TTS extension (Extensions, TTS, Select TTS Provider). This file only wires
// ST's functions into src/provider.mjs; the server calls are src/client.mjs,
// the panel src/panel.mjs, the preview
// player src/player.mjs. Loaded after the TTS extension (manifest
// loading_order), which then loads the provider if it was the one chosen.
import { getPreviewString, initVoiceMap, registerTtsProvider, saveTtsProviderSettings } from '../../tts/index.js';
import { createPanel, PANEL_HTML } from './src/panel.mjs';
import { createPlayer } from './src/player.mjs';
import { createProviderClass } from './src/provider.mjs';

const play = createPlayer(document.createElement('audio'), URL);

registerTtsProvider('VibeVoice', createProviderClass({
    html: PANEL_HTML,
    createPanel: () => createPanel(document),
    saveSettings: saveTtsProviderSettings,
    refreshVoiceMap: () => initVoiceMap(),
    previewText: getPreviewString,
    play,
    notify: error => toastr.error(String(error)),
}));
