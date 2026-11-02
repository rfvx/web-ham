// FT8 signal-to-noise ratio measurement, WSJT-X compatible.
//
// WSJT-X reports FT8 S/N as signal power relative to noise power in a 2500 Hz
// reference bandwidth (the same convention its signal reports use, see the
// WSJT-X User Guide: "signal reports are specified as signal-to-noise ratio
// (S/N) in dB, using a standard reference noise bandwidth of 2500 Hz").
//
// WSJT-X's decoder measures this as (lib/ft8/ft8b.f90):
//   arg = P_signal / P_noise - 1            ← subtract the noise already
//                                             present inside the signal bins
//   SNR  = 10·log10(arg) - C
// where P_signal is the power at the decoded FT8 tones summed over the
// transmission and P_noise is a wideband noise floor estimate. That ratio is a
// pure number, free of any window/FFT normalization; the constant is set by
// the reference bandwidth (so ft8sim constructs files whose "SNR_2500" comes
// out at the requested value, and the reported worst-case decode threshold is
// around −20 dB).
//
// This module reproduces that measurement directly from a time-domain frame:
//
//   P_signal: average power at the 7 Costas sync-tone frequencies, measured
//             with a windowed single-frequency Goertzel at the *exact* decoded
//             frequency (no bin quantization, no scalloping loss). The window
//             is one 0.16 s FT8 symbol, aligned to the signal (a coarse
//             off-by-dt alignment search picks the symbol grid that maximizes
//             Costas power, matching how WSJT-X peaks sync in time).
//
//   P_noise:  median power per bin across the FT8 passband (200–3000 Hz),
//             excluding the 8 tone bins of this signal, from the same symbol
//             windows. Median keeps other on-band signals from inflating the
//             floor (WSJT-X uses a lower-envelope baseline fit for the same
//             reason); for windowed Gaussian noise the bin "power" is
//             exponentially distributed, so median × 1/ln 2 = mean.
//
//   SNR = 10·log10( P_signal/P_noise - 1 ) + 10·log10( ENBW / 2500 )
//
// The +10·log10(ENBW/2500) term converts the per-measurement-bin noise power
// (whose equivalent noise bandwidth ENBW is window dependent, 9.375 Hz for a
// 0.16 s Hann window) into the 2500 Hz reference bandwidth.
//
// Returns a rounded integer dB in [−30, +30], or null when the frame/layout
// can't support a measurement (silence, missing tone, nothing to measure).
//
// Pure module: no DOM, no ft8State, no other app imports — unit-testable
// headless (see test/test-ft8-tome.mjs).

const FT8_SYMBOL_S = 0.160;                    // FT8 symbol duration
const FT8_TONE_SPACING_HZ = 6.25;              // tone grid
const FT8_COSTAS_TONES = [3, 1, 4, 0, 6, 5, 2]; // sync symbol tone indices
const FT8_NSYNC = FT8_COSTAS_TONES.length;
const FT8_PASSBAND_LOW_HZ = 200;
const FT8_PASSBAND_HIGH_HZ = 3000;
const FT8_REFERENCE_BW_HZ = 2500;              // WSJT-X S/N reference bandwidth

// Search radius around the decoder's dt hint (seconds) inside which the Costas
// alignment is refined. Covers the decoder's ±0.04 s quantization plus its
// ~0.18 s buffer-to-slot offset convention.
const FT8_DEFAULT_DT_SEARCH_S = 1.0;

// A windowed DFT of N noise samples at variance σ² per sample has, at a bin
// away from DC/Nyquist, E[|X|²] = σ²·Σw² exactly, and for a sinusoid of power
// P at the exact bin: |X|² = P·(Σw)²/2. The per-bin noise power is therefore
// exponentially distributed and its median is ln 2 × its mean.
const EXP_MEDIAN_TO_MEAN = 1 / Math.LN2;

export function measureFt8Snr(audio, sampleRate, toneHz, { dtSec = 0, searchSec = FT8_DEFAULT_DT_SEARCH_S } = {}) {
  if (!audio || !sampleRate || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return null;
  }
  if (!Number.isFinite(toneHz) || toneHz <= 0) {
    return null;
  }

  const n = Math.floor(FT8_SYMBOL_S * sampleRate);
  if (n < 16) return null;
  const window = makeHannWindow(n);

  // Window statistics: coherent gain (Σw) and noise bandwidth (Σw²·fs/(Σw)²).
  let sumW = 0;
  let sumW2 = 0;
  for (let i = 0; i < n; i += 1) {
    sumW += window[i];
    sumW2 += window[i] * window[i];
  }
  const enbwHz = (sumW2 * sampleRate) / (sumW * sumW);          // Hz
  const binHz = sampleRate / n;                                  // 6.25 Hz
  const refFactor = enbwHz / FT8_REFERENCE_BW_HZ;                // < 1
  const refCorrection = 10 * Math.log10(refFactor);

  // Legal range for the start of the first sync symbol: the transmission begins
  // at the slot start (synced Costas first, not at 0.16 s), and the last sync
  // symbol (index 6) must fit inside the frame.
  const minStart = 0;
  const maxStart = Math.max(0, audio.length - FT8_NSYNC * n);

  // Coarse alignment search: refine the hypothesized symbol grid by maximizing
  // the combined Costas-going power over ±searchSec around the decoder's dt.
  const hintSamples = Math.round(dtSec * sampleRate);
  const lo = Math.max(minStart, hintSamples - Math.round(searchSec * sampleRate));
  const hi = Math.min(maxStart, hintSamples + Math.round(searchSec * sampleRate));
  let step = Math.max(1, Math.round(sampleRate * 0.01));
  let bestStart = -1;
  let bestCost = -Infinity;
  for (let start = lo; start <= hi; start += step) {
    let cost = 0;
    let ok = 0;
    for (let i = 0; i < FT8_NSYNC; i += 1) {
      const symStart = start + i * n;
      if (symStart < 0 || symStart + n > audio.length) continue;
      cost += goertzelPower(audio, symStart, n, toneHz + FT8_COSTAS_TONES[i] * FT8_TONE_SPACING_HZ, sampleRate, window);
      ok += 1;
    }
    if (ok > 0 && cost > bestCost) {
      bestCost = cost;
      bestStart = start;
    }
  }
  // Fine refinement around best coarse alignment
  if (bestStart >= 0) {
    const flo = Math.max(minStart, bestStart - Math.round(sampleRate * 0.02));
    const fhi = Math.min(maxStart, bestStart + Math.round(sampleRate * 0.02));
    for (let start = flo; start <= fhi; start += 1) {
      let cost = 0;
      let ok = 0;
      for (let i = 0; i < FT8_NSYNC; i += 1) {
        const symStart = start + i * n;
        if (symStart < 0 || symStart + n > audio.length) continue;
        cost += goertzelPower(audio, symStart, n, toneHz + FT8_COSTAS_TONES[i] * FT8_TONE_SPACING_HZ, sampleRate, window);
        ok += 1;
      }
      if (ok > 0 && cost > bestCost) {
        bestCost = cost;
        bestStart = start;
      }
    }
  }
  if (bestStart < 0 || bestCost <= 0) {
    return null;
  }

  // P_signal: average power at the winning sync-tone frequencies.
  const sigPowers = [];
  for (let i = 0; i < FT8_NSYNC; i += 1) {
    const symStart = bestStart + i * n;
    if (symStart < 0 || symStart + n > audio.length) continue;
    sigPowers.push(goertzelPower(audio, symStart, n, toneHz + FT8_COSTAS_TONES[i] * FT8_TONE_SPACING_HZ, sampleRate, window));
  }
  if (!sigPowers.length) return null;
  const pSignal = sigPowers.reduce((a, b) => a + b, 0) / sigPowers.length;

  // P_noise: median power per bin over the passband (6.25 Hz grid), excluding
  // this signal's 8 tone bins ±1, from the same symbol windows.
  const startBin = Math.max(1, Math.floor(FT8_PASSBAND_LOW_HZ / binHz));
  const endBin = Math.min(Math.floor(n / 2) - 1, Math.ceil(FT8_PASSBAND_HIGH_HZ / binHz));
  const shiftSamples = Math.round(toneHz / binHz); // signal base tone bin index
  const toneBins = new Set();
  for (let t = 0; t < 8; t += 1) {
    for (let d = -1; d <= 1; d += 1) {
      toneBins.add(shiftSamples + t + d);
    }
  }
  const noisePowers = [];
  for (let i = 0; i < FT8_NSYNC; i += 1) {
    const symStart = bestStart + i * n;
    if (symStart < 0 || symStart + n > audio.length) continue;
    for (let b = startBin; b <= endBin; b += 1) {
      if (toneBins.has(b)) continue;
      const f = b * binHz;
      noisePowers.push(goertzelPower(audio, symStart, n, f, sampleRate, window));
    }
  }
  if (noisePowers.length < 8) return null;
  noisePowers.sort((a, b) => a - b);
  const medianNoise = noisePowers[Math.floor(noisePowers.length / 2)];
  if (!(medianNoise > 0)) return null;
  const pNoise = medianNoise * EXP_MEDIAN_TO_MEAN;

  const snrRatio = pSignal / pNoise - 1;        // subtract noise in the signal bins
  if (!(snrRatio > 0)) return null;
  const snr = 10 * Math.log10(snrRatio) + refCorrection;
  return Math.max(-30, Math.min(30, Math.round(snr)));
}

// Power |X(f)|² of `length` samples of `audio` starting at `offset`, with `window`,
// evaluated at the exact frequency `freqHz` (continuous Goertzel, no bin quantization).
function goertzelPower(audio, offset, length, freqHz, sampleRate, window) {
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < length; i += 1) {
    const sample = (audio[offset + i] || 0) * window[i];
    s0 = sample + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2;
}

function makeHannWindow(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }
  return w;
}