// ST's every stop of narration, seen in one place: ST's resetTtsPlayback
// empties the src of its audio element #tts_audio, and it is called at Stop
// (TTS Playback), Narrate on a message, Narrate all, /speak, a swipe, a
// deleted message and a chat change; ST tells a provider of none of them.
// watchStop calls stop() whenever that src is emptied; the next part's audio
// (a non-empty src) does not. ST starts the next render only after an await
// (TTS_JOB_STARTED, getVoice), so the observer's callback, queued at the
// mutation, runs before it: a Narrate's own new render is not cancelled.
// The element is made by ST's TTS init; if it is not there yet, the page's
// body is watched until it appears, then the element is watched once.

const AUDIO_ID = 'tts_audio';

/**
 * @param {{ getElementById(id: string): any, body: any }} root the page's document
 * @param {typeof MutationObserver} Observer the page's MutationObserver
 * @param {() => void} stop cancels the render in flight
 */
export function watchStop(root, Observer, stop) {
    const attach = audio => {
        const watch = new Observer(records => {
            // Each record's oldValue is the value the one before it set; the last value is the current one.
            const values = records.slice(1).map(r => r.oldValue).concat(audio.getAttribute('src'));
            if (values.includes('')) stop();
        });
        watch.observe(audio, { attributes: true, attributeFilter: ['src'], attributeOldValue: true });
    };
    const found = root.getElementById(AUDIO_ID);
    if (found) {
        attach(found);
        return;
    }
    let attached = false; // records already queued can still arrive after disconnect
    const wait = new Observer(() => {
        const audio = root.getElementById(AUDIO_ID);
        if (!audio || attached) return;
        attached = true;
        wait.disconnect();
        attach(audio);
    });
    wait.observe(root.body, { childList: true, subtree: true });
}
