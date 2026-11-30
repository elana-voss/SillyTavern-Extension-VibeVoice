# SillyTavern-Extension-VibeVoice

VibeVoice as a text-to-speech provider in SillyTavern. The voices are made
by a VibeVoice server running on your own computer
([SillyTavern-External-VibeVoice](https://github.com/elana-voss/SillyTavern-External-VibeVoice));
this extension adds it to SillyTavern's TTS settings, lists the server's
voices and adds new ones from an audio file (WAV, MP3 and what your browser
can play).

## Install

1. Install and start the server as its README says. It listens on
   `http://127.0.0.1:8095`.
2. In SillyTavern: Extensions (the cubes icon), Install extension, enter
   `https://github.com/elana-voss/SillyTavern-Extension-VibeVoice`, Install.
3. In Extensions, open TTS, choose **VibeVoice** under Select TTS Provider
   and tick Enabled.

## Use

The VibeVoice part of the TTS settings shows:

- **Server address**: `http://127.0.0.1:8095` by default. SillyTavern opened
  in a phone's browser calls the server from the phone: there, enter the
  computer's network address instead, such as `http://192.168.1.20:8095`.
- **Status**: `Connected: model 1.5B, 16 voices`, or why there is no
  connection and what to check.
- **Add voice** (1.5B model only): press **Choose audio file** and pick a
  recording of a few seconds of one person speaking (at most 60 seconds), give it a name (ASCII letters,
  digits, spaces, `-` and `_`) and press Upload. A WAV file is sent as it
  is; another file (WAV, MP3 and what your browser can play: FLAC and OGG
  in most, M4A not in every browser) is first converted by the browser to a
  24 kHz mono WAV. The server keeps it in its `voices` folder. With the 0.5B model, this part says that adding a voice
  needs the 1.5B.

Each character's voice is chosen in the TTS settings' voice list, as for any
provider. A voice can also be added without the extension: put a WAV file
(only WAV there) into the server's `voices` folder and press the TTS settings' **Reload** button.

The server's 16 starter voices (8 women, 8 men, named with speaker id and
accent, such as `VCTK-p341-woman-American`) come from the
[CSTR VCTK Corpus](https://doi.org/10.7488/ds/2645) (CC BY 4.0), which holds
recordings of 110 English speakers with various accents. For more voices,
download recordings of other speakers from there and add them as above.

When a line cannot be spoken (the server is not running, busy or the voice
was removed), SillyTavern shows why in a message at the corner of the screen.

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
