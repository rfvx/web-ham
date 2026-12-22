const FT8TS_URL = new URL("../../../vendor/ft8ts/ft8ts.mjs", import.meta.url).href;
const WORKER_URL = new URL("./ft8ts-worker.js", import.meta.url);

let decoderPromise = null;
let nextRequestId = 0;

export async function loadFt8Decoder() {
  if (!decoderPromise) {
    decoderPromise = createDecoder();
  }
  return decoderPromise;
}

async function createDecoder() {
  const module = await import(FT8TS_URL);
  const fallbackBook = new module.HashCallBook();
  const fallbackHistory = new module.FT8History();

  let worker = null;
  let pending = null;

  function failPending(error) {
    if (!pending) return;
    const { reject } = pending;
    pending = null;
    reject(error);
  }

  function handleMessage(event) {
    const { id, decoded, error } = event.data || {};
    if (!pending || pending.id !== id) return;
    const { resolve, reject } = pending;
    pending = null;
    if (error) reject(new Error(error));
    else resolve(normalizeDecodes(decoded));
  }

  function handleError(event) {
    const error = new Error(event.message || "FT8 decoder worker failed to load.");
    worker?.terminate();
    worker = null;
    failPending(error);
  }

  function ensureWorker() {
    if (worker) return worker;
    if (typeof Worker !== "function") return null;
    try {
      worker = new Worker(WORKER_URL, { type: "module" });
      worker.onmessage = handleMessage;
      worker.onerror = handleError;
      return worker;
    } catch {
      worker = null;
      return null;
    }
  }

  function decodeInCaller(samples, { slotMs, depth }) {
    const options = { sampleRate: 12000, depth, hashCallBook: fallbackBook };
    if (Number.isFinite(slotMs)) {
      options.history = fallbackHistory;
      options.slotStart = slotMs;
    }
    return normalizeDecodes(module.decodeFT8(samples, options));
  }

  function decode(samples, { slotMs, depth = 3 } = {}) {
    const audio = samples instanceof Float32Array ? samples : Float32Array.from(samples);
    const target = ensureWorker();
    if (!target) return Promise.resolve(decodeInCaller(audio, { slotMs, depth }));

    if (pending) {
      return Promise.reject(new Error("FT8 decoder is already decoding a frame."));
    }

    const id = ++nextRequestId;
    return new Promise((resolve, reject) => {
      pending = { id, resolve, reject };
      try {
        target.postMessage(
          { id, samples: audio, sampleRate: 12000, depth, slotMs },
          [audio.buffer]
        );
      } catch (error) {
        pending = null;
        reject(error);
      }
    });
  }

  function encode(text, toneHz) {
    return module.encodeFT8(text, { sampleRate: 12000, baseFrequency: toneHz });
  }

  return { decode, encode };
}

function normalizeDecodes(decoded) {
  return (decoded || []).filter(Boolean).map((message) => {
    const snr = Number(message.snr);
    // ft8ts returns a fractional S/N (e.g. -7.438…). WSJT-X reports whole dB
    // and every consumer here (decode rows, map spots, TX report formatting)
    // expects that, so round once at the boundary instead of per call site.
    const db = Number.isFinite(snr) ? Math.round(snr) : 0;
    return {
      text: message.msg,
      df: message.freq,
      dt: message.dt,
      db,
      snr: Number.isFinite(snr) ? db : null,
      sync: message.sync,
      ap: message.ap,
      snrMeasured: Number.isFinite(snr)
    };
  });
}
