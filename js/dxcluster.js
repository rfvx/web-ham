// DX cluster helpers: normalize a DX Summit spot into the shape the spots
// connector and logger already use. Pure and node-testable (see
// test-dxcluster.mjs), like js/psk.js, so it can be exercised without the
// connector's localStorage dependencies.

import { formatFrequency, inferBandFromFrequency, FT8_BAND_FREQUENCIES } from "./utils.js";

// Comments are free text, so these patterns are deliberately specific: the
// common digital modes first, then CW/phone, then the broad "DIGI" catch-all.
// AM is case-sensitive because lower-case "am" is ordinary English/German
// prose ("am 20m"), while an actual AM spot writes "AM". The same trick is not
// needed for USB/LSB/SSB/CW, which operators habitually lower-case.
const MODE_PATTERNS = [
  ["FT8", /\bFT8\b/i],
  ["FT4", /\bFT4\b/i],
  ["JS8", /\bJS8\b/i],
  ["MSK144", /\bMSK\s*144\b/i],
  ["MSK144", /\bMSK\b/i],
  ["FSK441", /\bFSK\s*441\b/i],
  ["FST4", /\bFST4\b/i],
  ["Q65", /\bQ65\b/i],
  ["WSPR", /\bWSPR\b/i],
  ["JT65", /\bJT\s*65\b/i],
  ["JT9", /\bJT\s*9\b/i],
  ["PSK31", /\bPSK\s*31\b/i],
  ["PSK", /\bPSK\b/i],
  ["RTTY", /\bRTTY\b/i],
  ["MFSK", /\bMFSK\b/i],
  ["OLIVIA", /\bOLIVIA\b/i],
  ["CONTESTIA", /\bCONTESTIA\b/i],
  ["VARAC", /\bVARAC\b/i],
  ["VARA", /\bVARA\b/i],
  ["SSTV", /\bSSTV\b/i],
  ["DMR", /\bDMR\b/i],
  ["C4FM", /\bC4FM\b/i],
  ["DSTAR", /\bD[-\s]?STAR\b/i],
  ["YSF", /\bYSF\b/i],
  ["PACKET", /\bPACKET\b/i],
  ["PKT", /\bPKT\b/i],
  ["APRS", /\bAPRS\b/i],
  ["CW", /\bCW\b/i],
  ["FM", /\bFM\b/i],
  ["AM", /\bAM\b/],
  ["USB", /\bUSB\b/i],
  ["LSB", /\bLSB\b/i],
  ["SSB", /\b(?:SSB|PHONE|VOICE)\b/i],
  ["DIGI", /\bDIGI(?:TAL)?\b/i],
];

// A future DX Summit payload may grow a mode field. Normalise the obvious
// spellings a cluster feed might use, but keep an unknown label rather than
// throwing away information we do not understand.
const MODE_ALIASES = {
  PHONE: "SSB",
  VOICE: "SSB",
  PACKET: "PKT",
  APRS: "PKT",
  DIGITAL: "DIGI",
  DATA: "DIGI",
  "D-STAR": "DSTAR",
  "D STAR": "DSTAR",
};

const SSB_MODES = new Set(["SSB", "USB", "LSB"]);
const DIGITAL_MODES = new Set([
  "FT8", "FT4", "JS8", "MSK144", "FSK441", "FST4", "Q65", "WSPR",
  "JT65", "JT9", "PSK31", "PSK", "RTTY", "MFSK", "OLIVIA", "CONTESTIA",
  "VARAC", "VARA", "SSTV", "DMR", "C4FM", "DSTAR", "YSF", "PKT", "PACKET",
  "APRS", "DIGI", "DATA",
]);

// FT4 and JS8 calling frequencies. FT8 is looked up from utils.js's shared
// table; its calling frequency is the dial frequency, and operators work a few
// kHz above it (live DX Summit spots sit from +0 to +3 kHz).
const FT4_CALLING_MHZ = [
  3.575, 7.0475, 10.140, 14.080, 18.104, 21.140, 24.919, 28.180, 50.318, 144.170,
];
const JS8_CALLING_MHZ = [
  1.842, 3.578, 7.078, 10.130, 14.078, 18.104, 21.078, 24.922, 28.078, 50.318, 144.178,
];

// Exact calling frequencies for modes that are otherwise hidden inside a
// broader band-plan segment. Windows are deliberately narrow; comments win
// when a spot is close to one of these but says something else.
const MODE_CALLING_FREQUENCIES = [
  { minMHz: 3.8445, maxMHz: 3.8455, mode: "SSTV" },
  { minMHz: 7.1705, maxMHz: 7.1715, mode: "SSTV" },
  { minMHz: 14.2295, maxMHz: 14.2305, mode: "SSTV" },
  { minMHz: 21.3395, maxMHz: 21.3405, mode: "SSTV" },
  { minMHz: 28.6795, maxMHz: 28.6805, mode: "SSTV" },
  { minMHz: 1.8845, maxMHz: 1.8855, mode: "AM" },
  { minMHz: 3.8845, maxMHz: 3.8855, mode: "AM" },
  { minMHz: 7.2895, maxMHz: 7.2905, mode: "AM" },
  { minMHz: 14.2855, maxMHz: 14.2865, mode: "AM" },
  { minMHz: 21.2895, maxMHz: 21.2905, mode: "AM" },
  { minMHz: 3.5895, maxMHz: 3.5905, mode: "RTTY" },
  { minMHz: 7.0395, maxMHz: 7.0405, mode: "RTTY" },
  { minMHz: 50.2795, maxMHz: 50.2805, mode: "MSK144" },
  { minMHz: 144.1495, maxMHz: 144.1505, mode: "MSK144" },
  { minMHz: 50.6195, maxMHz: 50.6205, mode: "PKT" },
  { minMHz: 144.3895, maxMHz: 144.3905, mode: "PKT" },
  { minMHz: 145.8245, maxMHz: 145.8255, mode: "PKT" },
];

// US band-plan segments, MHz, half-open [min, max). Sidebands follow the
// conventional rule: LSB below 10 MHz except the channelised 60m band, which
// is USB. Digital sub-bands are labelled DIGI rather than guessing RTTY vs
// PSK31 vs FT8; the specific calling frequencies above are checked first.
const FREQUENCY_MODE_SEGMENTS = [
  { minMHz: 0.1357, maxMHz: 0.1360, mode: "CW" },   // 2200m
  { minMHz: 0.1360, maxMHz: 0.1378, mode: "DIGI" },
  { minMHz: 0.472, maxMHz: 0.475, mode: "CW" },     // 630m
  { minMHz: 0.475, maxMHz: 0.479, mode: "DIGI" },
  { minMHz: 1.800, maxMHz: 1.843, mode: "CW" },     // 160m
  { minMHz: 1.843, maxMHz: 2.000, mode: "LSB" },
  { minMHz: 3.500, maxMHz: 3.570, mode: "CW" },     // 80m
  { minMHz: 3.570, maxMHz: 3.600, mode: "DIGI" },
  { minMHz: 3.600, maxMHz: 4.000, mode: "LSB" },
  { minMHz: 5.3305, maxMHz: 5.3335, mode: "USB" },  // 60m channels
  { minMHz: 5.3465, maxMHz: 5.3495, mode: "USB" },
  { minMHz: 5.3515, maxMHz: 5.3665, mode: "USB" },
  { minMHz: 5.3715, maxMHz: 5.3735, mode: "USB" },
  { minMHz: 5.4035, maxMHz: 5.4065, mode: "USB" },
  { minMHz: 7.000, maxMHz: 7.080, mode: "CW" },     // 40m
  { minMHz: 7.080, maxMHz: 7.125, mode: "DIGI" },
  { minMHz: 7.125, maxMHz: 7.300, mode: "LSB" },
  { minMHz: 10.100, maxMHz: 10.130, mode: "CW" },   // 30m
  { minMHz: 10.130, maxMHz: 10.150, mode: "DIGI" },
  { minMHz: 14.000, maxMHz: 14.070, mode: "CW" },   // 20m
  { minMHz: 14.070, maxMHz: 14.112, mode: "DIGI" },
  { minMHz: 14.112, maxMHz: 14.350, mode: "USB" },
  { minMHz: 18.068, maxMHz: 18.100, mode: "CW" },   // 17m
  { minMHz: 18.100, maxMHz: 18.110, mode: "DIGI" },
  { minMHz: 18.110, maxMHz: 18.168, mode: "USB" },
  { minMHz: 21.000, maxMHz: 21.070, mode: "CW" },   // 15m
  { minMHz: 21.070, maxMHz: 21.110, mode: "DIGI" },
  { minMHz: 21.110, maxMHz: 21.150, mode: "CW" },
  { minMHz: 21.150, maxMHz: 21.450, mode: "USB" },
  { minMHz: 24.890, maxMHz: 24.920, mode: "CW" },   // 12m
  { minMHz: 24.920, maxMHz: 24.930, mode: "DIGI" },
  { minMHz: 24.930, maxMHz: 24.990, mode: "USB" },
  { minMHz: 28.000, maxMHz: 28.070, mode: "CW" },   // 10m
  { minMHz: 28.070, maxMHz: 28.150, mode: "DIGI" },
  { minMHz: 28.150, maxMHz: 28.300, mode: "CW" },   // includes beacons
  { minMHz: 28.300, maxMHz: 29.000, mode: "USB" },
  { minMHz: 29.000, maxMHz: 29.200, mode: "AM" },
  { minMHz: 29.200, maxMHz: 29.300, mode: "USB" },
  { minMHz: 29.520, maxMHz: 29.700, mode: "FM" },
  { minMHz: 50.000, maxMHz: 50.100, mode: "CW" },   // 6m
  { minMHz: 50.100, maxMHz: 50.300, mode: "USB" },
  { minMHz: 50.300, maxMHz: 50.600, mode: "USB" },  // all-modes segment
  { minMHz: 50.600, maxMHz: 50.800, mode: "DIGI" },
  { minMHz: 51.000, maxMHz: 51.100, mode: "USB" },  // Pacific DX window
  { minMHz: 51.100, maxMHz: 54.000, mode: "FM" },
  { minMHz: 144.000, maxMHz: 144.200, mode: "CW" }, // 2m EME/weak signal
  { minMHz: 144.200, maxMHz: 144.275, mode: "USB" },
  { minMHz: 144.275, maxMHz: 144.300, mode: "CW" }, // propagation beacons
  { minMHz: 144.500, maxMHz: 144.600, mode: "USB" },
  { minMHz: 144.600, maxMHz: 148.000, mode: "FM" },
  { minMHz: 432.000, maxMHz: 432.100, mode: "CW" }, // 70cm
  { minMHz: 432.100, maxMHz: 432.300, mode: "USB" },
  { minMHz: 432.300, maxMHz: 432.400, mode: "CW" },
  { minMHz: 432.400, maxMHz: 433.000, mode: "USB" },
  { minMHz: 442.000, maxMHz: 450.000, mode: "FM" },
];

function normalizeModeLabel(value) {
  const label = String(value || "").trim().toUpperCase().split(/[\s/]+/)[0];
  if (!label) return "";
  return MODE_ALIASES[label] || label;
}

function resolveSideband(mode, frequencyHz) {
  if (mode !== "SSB" || !Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return mode;
  }
  const mhz = frequencyHz / 1_000_000;
  // 60m is channelised USB even though it sits below the usual 10 MHz split.
  if (mhz >= 5.25 && mhz < 5.45) return "USB";
  return mhz < 10 ? "LSB" : "USB";
}

function inferModeFromText(info) {
  const text = String(info || "");
  for (const [mode, pattern] of MODE_PATTERNS) {
    if (pattern.test(text)) return mode;
  }
  return "";
}

export function inferDxModeFromFrequency(frequencyHz) {
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) return "";
  const mhz = frequencyHz / 1_000_000;

  // Calling-frequency windows come first: an FT8 signal at 14.074 sits inside
  // the 20m RTTY/data segment, and the comment (if any) was handled before this
  // function was reached.
  for (const baseHz of Object.values(FT8_BAND_FREQUENCIES)) {
    if (frequencyHz >= baseHz && frequencyHz <= baseHz + 3_000) return "FT8";
  }
  for (const baseMHz of FT4_CALLING_MHZ) {
    // -0.5 kHz … +2.5 kHz around the dial frequency.
    if (mhz >= baseMHz - 0.0005 && mhz <= baseMHz + 0.0025) return "FT4";
  }
  for (const baseMHz of JS8_CALLING_MHZ) {
    if (mhz >= baseMHz - 0.0005 && mhz <= baseMHz + 0.0005) return "JS8";
  }
  for (const { minMHz, maxMHz, mode } of MODE_CALLING_FREQUENCIES) {
    if (mhz >= minMHz && mhz <= maxMHz) return mode;
  }

  const segment = FREQUENCY_MODE_SEGMENTS.find(
    (entry) => mhz >= entry.minMHz && mhz < entry.maxMHz,
  );
  return segment ? segment.mode : "";
}

export function inferDxMode(info, frequencyHz) {
  const commentMode = inferModeFromText(info);
  if (commentMode) return resolveSideband(commentMode, frequencyHz);
  return inferDxModeFromFrequency(frequencyHz);
}

// SSB is a family: filtering for SSB should show USB and LSB spots, while
// filtering for USB must not show LSB spots. DIGI is a family too, so one
// option covers FT8, RTTY, packet and the rest.
export function spotModeMatchesFilter(spotMode, filter) {
  const mode = String(spotMode || "").toUpperCase();
  const wanted = String(filter || "").toUpperCase();
  if (!wanted || mode === wanted) return true;

  if (SSB_MODES.has(wanted) && SSB_MODES.has(mode)) {
    if (wanted === "SSB") return true;
    return mode === "SSB";
  }

  if (wanted === "DIGI") return DIGITAL_MODES.has(mode);
  if (wanted === "PKT") return mode === "PKT" || mode === "PACKET" || mode === "APRS";
  return false;
}

export function parseDxSummitTime(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  // DX Summit timestamps are UTC but omit the Z suffix.
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeDxCall(value) {
  // Packet-cluster nodes append -@ to the originating callsign.
  return String(value || "").trim().toUpperCase().replace(/-@$/, "");
}

export function normalizeDxFrequencyHz(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;

  // DX Summit normally reports kHz. A handful of entries arrive in Hz
  // (7047500) or MHz (7.024), so prefer the kHz reading unless it falls outside
  // every amateur band and another reading lands inside one. This keeps 475
  // (630m, below 1 MHz) as kHz instead of treating it as 475 MHz.
  const candidates = [
    Math.round(numeric * 1_000),
    Math.round(numeric),
    Math.round(numeric * 1_000_000),
  ];
  if (inferBandFromFrequency(candidates[0])) return candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (inferBandFromFrequency(candidate)) return candidate;
  }
  return candidates[0];
}

export function normalizeDxClusterSpot(rawSpot) {
  if (!rawSpot || typeof rawSpot !== "object") return null;

  const activator = normalizeDxCall(rawSpot.dx_call);
  const frequencyHz = normalizeDxFrequencyHz(rawSpot.frequency);
  if (!activator || !frequencyHz) {
    return null;
  }

  const spotTime = parseDxSummitTime(rawSpot.time);
  const latitude = rawSpot.dx_latitude == null ? Number.NaN : Number(rawSpot.dx_latitude);
  // DX Summit encodes longitude west-positive: Bulgaria (25E) arrives as
  // -25.08, and the US (86W) arrives as +86.42. Negate it so Leaflet's normal
  // east-positive longitude puts every spot in the correct hemisphere.
  const longitude = rawSpot.dx_longitude == null ? Number.NaN : -Number(rawSpot.dx_longitude);
  const hasPosition =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  const explicitMode = normalizeModeLabel(rawSpot.mode);
  const mode = explicitMode
    ? resolveSideband(explicitMode, frequencyHz)
    : inferDxMode(rawSpot.info, frequencyHz);

  return {
    id: `dx-${rawSpot.id || `${activator}-${rawSpot.de_call || ""}-${frequencyHz}-${rawSpot.time || ""}`}`,
    kind: "dx",
    activator,
    call: activator,
    frequencyHz,
    frequencyText: formatFrequency(frequencyHz),
    band: inferBandFromFrequency(frequencyHz),
    mode,
    reference: "",
    parkName: "",
    locationDesc: String(rawSpot.dx_country || "").trim(),
    comments: String(rawSpot.info || "").trim(),
    source: "DX Summit",
    spotter: normalizeDxCall(rawSpot.de_call),
    spotTime,
    grid: "",
    latitude: hasPosition ? latitude : null,
    longitude: hasPosition ? longitude : null
  };
}
