// Self-check for the "responding to you" highlight rule in renderFt8TextDecodes:
// standard FT8 is "TO FROM payload", so a decode whose TO field is our own call
// is a station calling us. Run: node test-ft8-tome.mjs
import assert from "node:assert";

const norm = (v) => v.trim().toUpperCase();
function isToMe(text, myCall) {
  const tokens = (text || "").split(/\s+/);
  const isCq = /\bCQ\b/i.test(text);
  const toField = norm((tokens[0] || "").replace(/[<>]/g, ""));
  return !!norm(myCall) && !isCq && toField === norm(myCall);
}

assert.equal(isToMe("K1ABC EA7XYZ -12", "K1ABC"), true);   // answering us
assert.equal(isToMe("K1ABC EA7XYZ RR73", "K1ABC"), true);  // rogering us
assert.equal(isToMe("<K1ABC> EA7XYZ +03", "K1ABC"), true); // hashed TO field
assert.equal(isToMe("k1abc ea7xyz r-09", "K1ABC"), true);  // case-insensitive
assert.equal(isToMe("CQ K1ABC FN42", "K1ABC"), false);     // we are the caller, not the target
assert.equal(isToMe("EA7XYZ K1ABC -12", "K1ABC"), false);  // we are FROM (our own tx)
assert.equal(isToMe("CQ EA7XYZ IM76", "K1ABC"), false);    // unrelated CQ
assert.equal(isToMe("W1AW EA7XYZ -05", "K1ABC"), false);   // directed at someone else
assert.equal(isToMe("K1ABC EA7XYZ -12", ""), false);       // no call configured

// "New grid" field extraction — must skip RR73/RRR/73 (they match the grid regex).
function findGridField(text) {
  const tokens = norm(text || "").replace(/\s+/g, " ").trim().split(" ");
  for (const t of tokens) {
    if (t === "RR73" || t === "RRR" || t === "73") continue;
    if (/^[A-R]{2}\d{2}([A-X]{2})?$/.test(t)) return t.slice(0, 4);
  }
  return "";
}

assert.equal(findGridField("CQ K1ABC FN42"), "FN42");      // CQ with grid
assert.equal(findGridField("K1ABC EA7XYZ IM76GA"), "IM76"); // 6-char → field
assert.equal(findGridField("K1ABC EA7XYZ RR73"), "");       // roger, not a grid
assert.equal(findGridField("K1ABC EA7XYZ 73"), "");         // signoff
assert.equal(findGridField("K1ABC EA7XYZ -12"), "");        // report, not a grid
assert.equal(findGridField("CQ DX EA7XYZ IM76"), "IM76");   // directed CQ + grid

// Reply-button stage advance: clicking a station that answered you must pick the
// message that advances the QSO, not re-send your grid. Mirrors FT8_STAGE_REPLY +
// the CQ/unknown fallback in handleFt8DecodeAction (app.js).
const FT8_STAGE_REPLY = {
  "Grid copied": "report",
  "Report copied": "r-report",
  "R-report copied": "rrr",
  "RRR copied": "73",
  "RR73 copied": "73",
};
const replyAction = (stage, skipTx1) =>
  FT8_STAGE_REPLY[stage] || (skipTx1 ? "report" : "reply");

assert.equal(replyAction("Grid copied", false), "report");      // they sent grid → our report
assert.equal(replyAction("Report copied", false), "r-report");  // they sent report → R+report
assert.equal(replyAction("R-report copied", false), "rrr");     // they R+reported → RR73
assert.equal(replyAction("RR73 copied", false), "73");          // they confirmed → 73
assert.equal(replyAction("RRR copied", false), "73");           // RRR confirm → 73
assert.equal(replyAction("CQ copied", false), "reply");         // a CQ → grid reply
assert.equal(replyAction("CQ copied", true), "report");         // Skip Tx1 → report straight away
assert.equal(replyAction(undefined, false), "reply");           // unparseable → grid reply

console.log("ft8 to-me + new-grid + reply-stage advance: all assertions passed");

// ─── SNR measurement (WSJT-X compatible) ───────────────────────────────────────
// Exhaustive self-check of the real estimator in js/apps/ft8/snr.js
// (imported here, not duplicated). It must reproduce WSJT-X's S/N (signal power
// vs. noise in a 2500 Hz reference bandwidth) on synthetic frames built to a
// known SNR via the ft8sim recipe:
//   amplitude A = sqrt(2·(2500/(fs/2)))·10^(snr/20),  P_sig = A²/2,  noise σ = 1
// so the ground-truth SNR is exactly the requested value.
import { measureFt8Snr } from "../js/apps/ft8/snr.js";

const SR_HI = 24000;
const N_SLOT = SR_HI * 15;

function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussNoise(n, seed) {
  const out = new Float32Array(n);
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i += 1) {
    const u1 = Math.max(1e-12, rnd());
    const u2 = rnd();
    out[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  return out;
}

const COSTAS = [3, 1, 4, 0, 6, 5, 2];
const NSYM = 79;

// Full FT8 message: Costas sync blocks at symbols 0–6 / 36–42 / 72–78,
// cycling data tones elsewhere.
function syntheticFrame(sr, toneHz, startSec, amp, sigma, seed) {
  const n = Math.floor(sr * 15);
  const buf = new Float32Array(n);
  const symLen = Math.round(0.16 * sr);
  const s0 = Math.round(startSec * sr);
  let dataTone = 0;
  for (let k = 0; k < NSYM; k += 1) {
    let tone;
    if (k < 7) tone = COSTAS[k];
    else if (k < 36) tone = dataTone++ % 8;
    else if (k < 43) tone = COSTAS[k - 36];
    else if (k < 72) tone = dataTone++ % 8;
    else tone = COSTAS[k - 72];
    const f = toneHz + tone * 6.25;
    const start = s0 + k * symLen;
    for (let i = 0; i < symLen; i += 1) {
      const idx = start + i;
      if (idx >= 0 && idx < n) buf[idx] += amp * Math.sin((2 * Math.PI * f * i) / sr);
    }
  }
  const noise = gaussNoise(n, seed);
  for (let i = 0; i < n; i += 1) buf[i] += sigma * noise[i];
  return buf;
}

function ft8simAmp(sr, targetDb, sigma) {
  const br = 2500 / (sr / 2);
  return sigma * Math.sqrt(2 * br) * Math.pow(10, targetDb / 20);
}

// Sanity: null/zero inputs return null.
assert.equal(measureFt8Snr(null, 12000, 1500), null, "null audio → null");
assert.equal(measureFt8Snr(new Float32Array(N_SLOT), 0, 1500), null, "zero sampleRate → null");
assert.equal(measureFt8Snr(new Float32Array(N_SLOT), 12000, 0), null, "zero toneHz → null");
assert.equal(measureFt8Snr(new Float32Array(N_SLOT), 12000, -100), null, "negative toneHz → null");

// Ground-truth accuracy: WSJT-X-compatible SNR must come out within ±2 dB of
// the ft8sim-level SNR the frame was built for, across sample rates, levels,
// signal starts, and noise draws.
let tolerance = 0;
for (const sr of [12000, 24000]) {
  for (const target of [-20, -10, 0, 10]) {
    for (const seed of [1, 9]) {
      const amp = ft8simAmp(sr, target, 1);
      const startSec = (seed % 3) * 0.5 + 0.5;
      const toneHz = 1500 + Math.round((seed % 3) * 12.4);
      const frame = syntheticFrame(sr, toneHz, startSec, amp, 1, seed);
      // Decoder-style dt hint: true start + ~0.18 s buffer offset convention.
      const measured = measureFt8Snr(frame, sr, toneHz, { dtSec: startSec + 0.18 });
      assert(measured !== null, `snr must be measured for fs=${sr} target=${target} seed=${seed}`);
      assert(measured >= -30 && measured <= 30, `snr ${measured} must stay within clamp`);
      const delta = Math.abs(measured - target);
      if (delta > 2) {
        tolerance += 1;
        console.warn(`  off by ${delta.toFixed(1)} dB: fs=${sr} target=${target}dB seed=${seed} → ${measured}dB`);
      }
      assert(delta <= 2, `fs=${sr} target=${target}dB: got ${measured}dB (must be ≤${target + 2}dB away)`);
    }
  }
}
if (tolerance === 0) console.log("  accuracy sweep 12000/24000 Hz, −20…+10 dB: all within ±2 dB");

// dt-hint robustness: exact hint, and ±0.5 s-off hint, both still recover the
// signal (the symbol-grid search absorbs the decoder's dt quantization).
{
  const sr = 12000;
  const frame = syntheticFrame(sr, 1500, 1.05, ft8simAmp(sr, -10, 1), 1, 5);
  for (const hint of [1.05, 1.05 + 0.5, 1.05 - 0.5, 1.23]) {
    const m = measureFt8Snr(frame, sr, 1500, { dtSec: hint });
    assert(m !== null && Math.abs(m - -10) <= 2, `dt hint +${(hint - 1.05).toFixed(2)}s → ${m}dB (want ≈ −10)`);
  }
  console.log("  dt-hint robustness: exact/±0.5 s hints all recover −10 dB");
}

// Monotonicity: at fixed noise (same seed ⇒ identical draw), a stronger signal
// must read at least as loud, and both must stay accurate.
{
  const sr = 12000;
  const weak = syntheticFrame(sr, 1500, 0.9, ft8simAmp(sr, -15, 1), 1, 11);
  const strong = syntheticFrame(sr, 1500, 0.9, ft8simAmp(sr, 0, 1), 1, 11);
  const weakSnr = measureFt8Snr(weak, sr, 1500, { dtSec: 0.9 + 0.18 });
  const strongSnr = measureFt8Snr(strong, sr, 1500, { dtSec: 0.9 + 0.18 });
  assert(weakSnr !== null && strongSnr !== null, "monotonicity cases must return values");
  assert(Math.abs(weakSnr - -15) <= 2, `weak ≈ −15 dB (got ${weakSnr})`);
  assert(Math.abs(strongSnr - 0) <= 2, `strong ≈ 0 dB (got ${strongSnr})`);
  assert(strongSnr > weakSnr, `stronger signal must read higher: ${weakSnr} vs ${strongSnr}`);
  console.log(`  monotonicity: signal −15dB→${weakSnr}, 0dB→${strongSnr} (monotonic, accurate)`);
}

// Clamps: a +40 dB signal caps at +30.
{
  const sr = 12000;
  const frame = syntheticFrame(sr, 1500, 0.8, ft8simAmp(sr, 40, 1), 1, 4);
  const m = measureFt8Snr(frame, sr, 1500, { dtSec: 0.8 + 0.18 });
  assert(m === 30, `+40 dB signal → +30 clamp (got ${m})`);
  console.log("  clamp: +30 enforced");
}

// Noise only: no signal to lock onto — must not report a loud decode. It may
// align to a noise fluctuation and report a low value or null.
{
  const values = [];
  for (let seed = 1; seed <= 4; seed += 1) {
    const m = measureFt8Snr(gaussNoise(N_SLOT, seed), SR_HI, 1500, { dtSec: 0 });
    if (m !== null) values.push(m);
  }
  assert(values.every((v) => v <= -20), `noise-only must stay ≤ −20 dB, got [${values.join(", ")}]`);
  console.log(`  noise-only [${values.join(", ")}] dB: no false loud decode`);
}

console.log("measureFt8Snr (real module, WSJT-X reference bandwidth): all assertions passed");
console.log("All WebHam FT8 tests passed");
