# SillyTavern-Extension-VibeVoice

Text-to-speech for SillyTavern with Microsoft VibeVoice, running locally on
your NVIDIA GPU. It has two parts: the
[VibeVoice server](https://github.com/elana-voss/SillyTavern-External-VibeVoice),
which generates the audio, and this extension, which connects SillyTavern to
it. This page covers the setup of both.

## Requirements

- SillyTavern
- NVIDIA GPU with a current driver and 4 GB VRAM (2 GB for the smaller model)
- CPU with AVX2
- Windows, or Linux with glibc 2.35 or later (Ubuntu 22.04, Debian 12)
- 5 GB of free disk space

## Setup

### 1. Start the server

1. Download the Windows or Linux zip from the
   [latest release](https://github.com/elana-voss/SillyTavern-External-VibeVoice/releases/latest).
2. Extract it. The folder's path must not contain accented or non-Latin
   characters.
3. Run `start.bat` in the extracted folder (Linux: `./start.sh`).
4. At the first start, choose a model: press Enter for 1.5B (16 voices, and
   you can add your own), or 2 for 0.5B (faster, two fixed voices). The
   model is downloaded once.

The server is ready when it prints its address, `http://127.0.0.1:8095`.
It runs until you close its window.

### 2. Install the extension

1. In SillyTavern, open **Extensions** (the cubes icon) and click
   **Install extension**.
2. Enter `https://github.com/elana-voss/SillyTavern-Extension-VibeVoice`
   and confirm.

### 3. Connect and choose voices

1. In **Extensions**, open **TTS** and set **Select TTS Provider** to
   **VibeVoice**. **Status** now reads `Connected: model 1.5B, 16 voices`.
2. In the voice list of the same panel, assign a voice to each character.
3. Tick **Enabled**, and **Auto Generation** to have each new message read
   aloud.

Afterwards, start the server whenever you want to use TTS. It keeps the
model you chose.

## Troubleshooting

- **Status reads "Not connected"**: the server window must be open, and
  **Server address** must match the address the server printed (default
  `http://127.0.0.1:8095`).
- **The model download stops or reports 429**: see
  [If the download stops](https://github.com/elana-voss/SillyTavern-External-VibeVoice#if-the-download-stops).
- **Add voice shows no upload form**: the server runs the 0.5B model. Only
  1.5B takes added voices.
- **A message is not read aloud**: SillyTavern shows the reason in a
  notification (server not running, busy, or the voice was removed).

## Adding a voice

Requires the 1.5B model. Under **Add voice** in the TTS panel, click
**Choose audio file**, select a clear recording of one person speaking (10
seconds is enough, 60 is the limit), enter a name (letters, digits, spaces,
`-` and `_`) and click **Upload**. WAV and MP3 work, as does any other
format your browser can decode. The voice then appears in the voice list.

Alternatively, copy a WAV file into the server's `voices` folder and click
**Reload** in the TTS panel.

## Using a phone or another device

If SillyTavern is opened in a browser on another device, that device
connects to the server directly. Set **Server address** to the computer's
network address, for example `http://192.168.1.20:8095`, and allow port 8095
through the computer's firewall. The server has no password: any device
that can reach the port can use it.

## Included voices

The 16 voices (8 women, 8 men, named by speaker id and accent, for example
`VCTK-p341-woman-American`) are from the
[CSTR VCTK Corpus](https://doi.org/10.7488/ds/2645) (CC BY 4.0), which has
110 English speakers. Recordings of the others can be added as above.

## Development

`src/client.mjs` calls the server's HTTP API, `src/provider.mjs` is the
provider SillyTavern's TTS extension calls, `src/panel.mjs` the panel,
`src/player.mjs` plays a voice preview, and `index.js` connects them to
SillyTavern.

The tests live on the branch `tests` (main plus `tests/`, `tools/testbed/`,
`package.json` and the workflow), so they never reach a user's SillyTavern,
which installs the default branch. There, `npm test` runs the tests (Node 20
or later) against a fake of the server, and `tools/testbed/run.mjs` uses the
extension once in a test SillyTavern in a headless browser (its head says
how).

## Licence

AGPL-3.0 (`LICENSE`), as SillyTavern.
