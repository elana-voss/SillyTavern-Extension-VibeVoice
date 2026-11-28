// Plays a voice preview in the browser: one at a time, a new one stopping
// the one before. The stopped one's cut-off is no error to show, and each
// preview's object URL is freed once it ends or the next one starts. The
// audio element and URL come in as arguments, so the tests run it in Node.

/**
 * @param {{pause: () => void, play: () => Promise<void>, src: string, onended: (() => void)|null}} audio
 * @param {{createObjectURL: (blob: Blob) => string, revokeObjectURL: (url: string) => void}} urls
 * @returns {(blob: Blob) => Promise<void>}
 */
export function createPlayer(audio, urls) {
    let current = null;
    const free = () => {
        if (current) urls.revokeObjectURL(current);
        current = null;
    };
    return async function play(blob) {
        audio.pause();
        free();
        const url = urls.createObjectURL(blob);
        current = url;
        audio.src = url;
        audio.onended = () => { if (current === url) free(); };
        try {
            await audio.play();
        } catch (error) {
            // pause() or a new src cuts off the play() before it: no failure.
            if (error?.name === 'AbortError') return;
            throw error;
        }
    };
}
