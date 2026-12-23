// Self-check for js/dxcluster.js DX Summit normalization. Run: node test-dxcluster.mjs
import assert from "node:assert";
import {
  inferDxMode,
  inferDxModeFromFrequency,
  normalizeDxClusterSpot,
  normalizeDxFrequencyHz,
  parseDxSummitTime,
  spotModeMatchesFilter,
} from "../js/dxcluster.js";

const spot = normalizeDxClusterSpot({
  id: 68715117,
  info: "UK EI CONTEST",
  dx_country: "Bulgaria",
  dx_latitude: 42.83,
  dx_longitude: -25.08,
  de_call: "W1CTN-@",
  frequency: 14220.2,
  time: "2026-10-31T15:19:16",
  dx_call: "lz5r",
});

assert.equal(spot.id, "dx-68715117");
assert.equal(spot.kind, "dx");
assert.equal(spot.activator, "LZ5R");
assert.equal(spot.call, "LZ5R");
assert.equal(spot.spotter, "W1CTN");
assert.equal(spot.frequencyHz, 14_220_200);
assert.equal(spot.frequencyText, "14.220200 MHz");
assert.equal(spot.band, "20m");
assert.equal(spot.mode, "USB", "20m phone with no comment token infers USB");
assert.equal(spot.locationDesc, "Bulgaria");
assert.equal(spot.source, "DX Summit");
assert.equal(spot.latitude, 42.83);
// The feed's longitude is west-positive; Bulgaria is 25.08E on a map.
assert.equal(spot.longitude, 25.08);
assert.equal(spot.spotTime.toISOString(), "2026-10-31T15:19:16.000Z");

const usSpot = normalizeDxClusterSpot({
  id: 68735086,
  dx_country: "United States",
  dx_latitude: 35.87,
  dx_longitude: 86.42,
  frequency: 14310,
  time: "2026-11-03T20:38:27",
  dx_call: "KO4FX",
});
assert.equal(usSpot.longitude, -86.42, "US west longitude must plot in the United States");
assert.equal(usSpot.mode, "USB");

// ── Comment mode tokens ─────────────────────────────────────────────────────
assert.equal(inferDxMode("FT8 -18dB from CN89 2610Hz"), "FT8");
assert.equal(inferDxMode("USB EL88rl -> FM29hn"), "USB");
assert.equal(inferDxMode("CQ CW"), "CW");
assert.equal(inferDxMode("ssb - BAFARA AWARD"), "SSB");
assert.equal(inferDxMode("JARL 100th Anv. Station SSB", 7_093_000), "LSB");
assert.equal(inferDxMode("ssb", 7_180_000), "LSB");
assert.equal(inferDxMode("ssb", 14_225_000), "USB");
assert.equal(inferDxMode("SSB", 5_357_000), "USB", "60m is USB even under 10 MHz");
assert.equal(inferDxMode("MSK JN76", 50_280_000), "MSK144");
assert.equal(inferDxMode("2M PKT ARISS", 144_390_000), "PKT");
assert.equal(inferDxMode("RTTY CQ RTTY", 7_041_000), "RTTY");
assert.equal(inferDxMode("VarAC VARA Digi Mode", 7_104_200), "VARAC");
assert.equal(inferDxMode("AM250 CLUB STATION", 14_074_000), "FT8", "AM250 is a callsign, not AM mode");
assert.equal(inferDxMode("am on 20m", 14_225_000), "USB", "lower-case English 'am' is not AM mode");
assert.equal(inferDxMode(""), "");

// Comment tokens beat frequency inference, even on a calling frequency.
assert.equal(inferDxMode("FT8", 14_080_000), "FT8");
assert.equal(inferDxMode("FT4", 14_074_000), "FT4");
assert.equal(inferDxMode("CW", 14_074_000), "CW");

// ── Frequency inference: calling windows ────────────────────────────────────
assert.equal(inferDxMode("", 14_074_000), "FT8");
assert.equal(inferDxMode("", 14_075_200), "FT8");
assert.equal(inferDxMode("", 14_080_000), "FT4");
assert.equal(inferDxMode("", 14_082_100), "FT4");
assert.equal(inferDxMode("", 7_047_500), "FT4");
assert.equal(inferDxMode("", 7_074_000), "FT8");
assert.equal(inferDxMode("", 3_573_000), "FT8");
assert.equal(inferDxMode("", 3_575_000), "FT8", "80m FT8 window takes priority over FT4 overlap");
assert.equal(inferDxMode("", 3_578_000), "JS8");
assert.equal(inferDxMode("", 14_078_000), "JS8");
assert.equal(inferDxMode("", 5_357_000), "FT8");
assert.equal(inferDxMode("", 5_358_500), "FT8");
assert.equal(inferDxMode("", 5_359_500), "FT8");
assert.equal(inferDxMode("", 50_313_000), "FT8");
assert.equal(inferDxMode("", 50_318_000), "FT4");
assert.equal(inferDxMode("", 50_280_000), "MSK144");
assert.equal(inferDxMode("", 144_174_000), "FT8");
assert.equal(inferDxMode("", 144_150_000), "MSK144");
assert.equal(inferDxMode("", 144_390_000), "PKT");
assert.equal(inferDxMode("", 432_174_000), "FT8");

// ── Frequency inference: US band-plan segments ──────────────────────────────
assert.equal(inferDxMode("", 1_840_000), "FT8");
assert.equal(inferDxMode("", 1_864_000), "LSB");
assert.equal(inferDxMode("", 3_547_000), "CW");
assert.equal(inferDxMode("", 7_027_000), "CW");
assert.equal(inferDxMode("", 7_180_000), "LSB");
assert.equal(inferDxMode("", 5_404_000), "USB");
assert.equal(inferDxMode("", 10_120_000), "CW");
assert.equal(inferDxMode("", 10_145_000), "DIGI");
assert.equal(inferDxMode("", 14_225_000), "USB");
assert.equal(inferDxMode("", 18_130_000), "USB");
assert.equal(inferDxMode("", 21_020_000), "CW");
assert.equal(inferDxMode("", 21_300_000), "USB");
assert.equal(inferDxMode("", 24_950_000), "USB");
assert.equal(inferDxMode("", 28_400_000), "USB");
assert.equal(inferDxMode("", 28_226_000), "CW");
assert.equal(inferDxMode("", 29_100_000), "AM");
assert.equal(inferDxMode("", 29_600_000), "FM");
assert.equal(inferDxMode("", 50_125_000), "USB");
assert.equal(inferDxMode("", 51_300_000), "FM");
assert.equal(inferDxMode("", 144_119_000), "CW");
assert.equal(inferDxMode("", 144_225_000), "USB");
assert.equal(inferDxMode("", 146_520_000), "FM");
assert.equal(inferDxMode("", 475_000), "DIGI");
assert.equal(inferDxMode("", 0), "");
assert.equal(inferDxMode("", 70_010_000), "", "outside every supported band stays unknown");

// Specific calling frequencies hidden inside broader segments.
assert.equal(inferDxMode("", 7_040_000), "RTTY");
assert.equal(inferDxMode("", 3_590_000), "RTTY");
assert.equal(inferDxMode("", 14_230_000), "SSTV");
assert.equal(inferDxMode("", 28_680_000), "SSTV");
assert.equal(inferDxMode("", 14_286_000), "AM");
assert.equal(inferDxMode("", 14_285_000), "USB", "live W2C special event 1 kHz below AM calling stays USB");
assert.equal(inferDxModeFromFrequency(7_074_000), "FT8");

// ── API mode field takes priority over comments/frequency ───────────────────
const apiModeSpot = normalizeDxClusterSpot({
  dx_call: "K1ABC",
  frequency: 14074,
  info: "FT8",
  mode: "FT4",
});
assert.equal(apiModeSpot.mode, "FT4");
assert.equal(
  normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 14225, mode: "PHONE" }).mode,
  "USB",
  "API PHONE alias resolves to the phone sideband for the band",
);
assert.equal(
  normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 7180, mode: "SSB" }).mode,
  "LSB",
);
assert.equal(
  normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 144390, mode: "PACKET" }).mode,
  "PKT",
);
assert.equal(
  normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 14074, mode: "CW" }).mode,
  "CW",
);

// ── Frequency unit recovery ─────────────────────────────────────────────────
assert.equal(normalizeDxFrequencyHz(14220.2), 14_220_200);
assert.equal(normalizeDxFrequencyHz(475), 475_000, "630m is not mistaken for 475 MHz");
assert.equal(normalizeDxFrequencyHz(7047500), 7_047_500, "Hz-valued spot recovers 40m");
assert.equal(normalizeDxFrequencyHz(7.024), 7_024_000, "MHz-valued spot recovers 40m");
assert.equal(normalizeDxFrequencyHz(144.39), 144_390_000);
assert.equal(normalizeDxFrequencyHz(0), 0);
assert.equal(normalizeDxFrequencyHz(NaN), 0);

const hzSpot = normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 7_047_500, info: "ft4" });
assert.equal(hzSpot.frequencyHz, 7_047_500);
assert.equal(hzSpot.band, "40m");
assert.equal(hzSpot.mode, "FT4");

const mhzSpot = normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 7.024, info: "Special Call Anniversary" });
assert.equal(mhzSpot.frequencyHz, 7_024_000);
assert.equal(mhzSpot.band, "40m");
assert.equal(mhzSpot.mode, "CW");

const malformedFrequency = normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 70010, info: "" });
assert.equal(malformedFrequency.frequencyHz, 70_010_000);
assert.equal(malformedFrequency.band, "");
assert.equal(malformedFrequency.mode, "");

// ── Mode filter family semantics ────────────────────────────────────────────
assert.equal(spotModeMatchesFilter("USB", "SSB"), true);
assert.equal(spotModeMatchesFilter("LSB", "SSB"), true);
assert.equal(spotModeMatchesFilter("SSB", "USB"), true);
assert.equal(spotModeMatchesFilter("SSB", "LSB"), true);
assert.equal(spotModeMatchesFilter("USB", "USB"), true);
assert.equal(spotModeMatchesFilter("LSB", "LSB"), true);
assert.equal(spotModeMatchesFilter("LSB", "USB"), false, "USB filter must not show LSB spots");
assert.equal(spotModeMatchesFilter("USB", "LSB"), false, "LSB filter must not show USB spots");

assert.equal(spotModeMatchesFilter("FT8", "DIGI"), true);
assert.equal(spotModeMatchesFilter("RTTY", "DIGI"), true);
assert.equal(spotModeMatchesFilter("PKT", "DIGI"), true);
assert.equal(spotModeMatchesFilter("DIGI", "DIGI"), true);
assert.equal(spotModeMatchesFilter("DIGI", "FT8"), false);
assert.equal(spotModeMatchesFilter("CW", "DIGI"), false);
assert.equal(spotModeMatchesFilter("PKT", "PKT"), true);
assert.equal(spotModeMatchesFilter("FT8", ""), true);
assert.equal(spotModeMatchesFilter("", "FT8"), false);
assert.equal(spotModeMatchesFilter("", ""), true);

assert.equal(
  parseDxSummitTime("2026-10-31T15:19:16+00:00").toISOString(),
  "2026-10-31T15:19:16.000Z",
);
assert.equal(parseDxSummitTime(""), null);

assert.equal(normalizeDxClusterSpot({}), null);
assert.equal(normalizeDxClusterSpot({ dx_call: "K1ABC", frequency: 0 }), null);
assert.equal(normalizeDxClusterSpot({ frequency: 14074 }), null);

const noPosition = normalizeDxClusterSpot({
  id: 1,
  dx_call: "K1ABC",
  de_call: "G3XYZ",
  frequency: 14074,
  dx_latitude: null,
  dx_longitude: null,
  time: "2026-10-31T15:19:16",
});
assert.equal(noPosition.latitude, null);
assert.equal(noPosition.longitude, null);
assert.equal(noPosition.mode, "FT8", "empty comments at the FT8 calling frequency infer FT8");

console.log("dxcluster.js: all assertions passed");
