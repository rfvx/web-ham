import assert from "node:assert/strict";
import { loadFt8Decoder } from "../js/apps/ft8/ft8-decoder.js";

const decoder = await loadFt8Decoder();

const waveform = decoder.encode("CQ K1ABC FN42", 1500);
assert(waveform instanceof Float32Array, "encoder returns a Float32Array");
assert(waveform.length > 12000 * 12, "encoder emits a full FT8 transmission");

const frame = new Float32Array(12000 * 15);
frame.set(waveform);

const decoded = await decoder.decode(frame, { depth: 2 });
const message = decoded.find((entry) => entry.text === "CQ K1ABC FN42");
assert(message, "round-trip decode returns the encoded message");
assert.equal(message.snrMeasured, true, "decoder supplies a measured SNR");
assert(Number.isFinite(message.db), "decoded SNR is numeric");
assert(message.df > 1400 && message.df < 1600, "decoded tone is near 1500 Hz");

console.log("ft8ts decoder round-trip: all assertions passed");
