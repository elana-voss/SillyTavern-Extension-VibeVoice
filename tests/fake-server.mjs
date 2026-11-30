// A fake of the VibeVoice server's HTTP API for the tests: answers like the
// real one, or fails in each way the real one (or the network) can. `mode`
// is set per test: ok, refuse (status + JSON error), not-json, hang, drop,
// not-audio, bad-shape, hold (a render answered never; `holding` set when it
// arrives, `renderClosed` when the client closes it). Its limits differ from the real server's, so a test
// shows the extension takes them from /status.
import http from 'node:http';

/** A WAV of 0.1 s of silence, 16 kHz mono 16-bit. */
export function silentWav() {
    const samples = 1600;
    const buf = Buffer.alloc(44 + samples * 2);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + samples * 2, 4);
    buf.write('WAVEfmt ', 8);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(16000, 24);
    buf.writeUInt32LE(32000, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(samples * 2, 40);
    return buf;
}

/**
 * Starts the fake on a free port of 127.0.0.1.
 * @returns {Promise<{address: string, state: object, requests: object[], close: () => Promise<void>}>}
 */
export async function startFake() {
    const state = {
        mode: 'ok',
        renderRequests: 0,
        status: 500,
        message: 'the engine failed',
        holding: false,
        renderClosed: false,
        model: '1.5B',
        voices: [{ name: 'VCTK-p225-woman', voice_id: 'VCTK-p225-woman' }],
        limits: { max_request_bytes: 2 * 1024 * 1024, max_waiting_renders: 2, max_voice_seconds: 30, max_name_chars: 20 },
    };
    const requests = [];
    const sockets = new Set();
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            const body = Buffer.concat(chunks);
            requests.push({ method: req.method, url: req.url, headers: req.headers, body });
            answer(state, req, res, body);
        });
    });
    server.on('connection', s => {
        sockets.add(s);
        s.on('close', () => sockets.delete(s));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    return {
        address: `http://127.0.0.1:${port}`,
        state,
        requests,
        close: () => new Promise(resolve => {
            for (const s of sockets) s.destroy();
            server.close(() => resolve());
        }),
    };
}

function send(res, status, type, body) {
    res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
    res.end(body);
}

function answer(state, req, res, body) {
    switch (state.mode) {
        case 'hang': return; // never answers
        case 'drop': req.socket.destroy(); return;
        case 'refuse': return send(res, state.status, 'application/json', JSON.stringify({ error: state.message }));
        case 'not-json': return send(res, 200, 'text/html', '<html><body>another program</body></html>');
        case 'bad-shape': return send(res, 200, 'application/json', JSON.stringify({ hello: 1 }));
        default: break;
    }
    const route = `${req.method} ${req.url}`;
    if (route === 'GET /status') {
        return send(res, 200, 'application/json', JSON.stringify({
            model: state.model, voices: state.voices.length, uploads: state.model === '1.5B', ...state.limits,
        }));
    }
    if (route === 'GET /voices') return send(res, 200, 'application/json', JSON.stringify(state.voices));
    if (route === 'POST /render') {
        state.renderRequests++;
        if (state.mode === 'hold') {
            state.holding = true;
            res.once('close', () => { state.renderClosed = true; });
            return;
        }
        if (state.mode === 'not-audio') return send(res, 200, 'text/plain', 'not audio');
        const { voice } = JSON.parse(body.toString('utf8'));
        if (!state.voices.some(v => v.voice_id === voice)) {
            return send(res, 404, 'application/json', JSON.stringify({ error: `no voice named "${voice}"` }));
        }
        return send(res, 200, 'audio/wav', silentWav());
    }
    if (route === 'POST /voices') {
        const name = /name="name"\r\n\r\n([^\r]*)/.exec(body.toString('latin1'))?.[1] ?? '';
        state.voices.push({ name, voice_id: name });
        return send(res, 201, 'application/json', JSON.stringify({ name, voice_id: name }));
    }
    return send(res, 404, 'application/json', JSON.stringify({ error: `no such route: ${route}` }));
}
