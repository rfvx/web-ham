import { decodeFT8, FT8History, HashCallBook } from "../../../vendor/ft8ts/ft8ts.mjs";

const book = new HashCallBook();
const history = new FT8History();

self.onmessage = (event) => {
  const { id, samples, sampleRate, depth, slotMs } = event.data || {};
  try {
    const options = { sampleRate, depth, hashCallBook: book };
    if (Number.isFinite(slotMs)) {
      options.history = history;
      options.slotStart = slotMs;
    }
    const decoded = decodeFT8(samples, options);
    self.postMessage({ id, decoded });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
