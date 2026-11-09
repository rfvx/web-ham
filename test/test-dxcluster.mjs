// Self-check for js/dxcluster.js DX Summit normalization. Run: node test-dxcluster.mjs
import assert from "node:assert";
import {
  inferDxMode,
  normalizeDxClusterSpot,
  parseDxSummitTime,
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
assert.equal(spot.mode, "", "no mode token in comments -> empty");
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

assert.equal(inferDxMode("FT8 -18dB from CN89 2610Hz"), "FT8");
assert.equal(inferDxMode("USB EL88rl -> FM29hn"), "USB");
assert.equal(inferDxMode("CQ CW"), "CW");
assert.equal(inferDxMode("ssb - BAFARA AWARD"), "SSB");
assert.equal(inferDxMode(""), "");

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
assert.equal(noPosition.mode, "", "DX Summit JSON has no mode field");

console.log("dxcluster.js: all assertions passed");
