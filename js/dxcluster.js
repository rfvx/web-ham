// DX cluster helpers: normalize a DX Summit spot into the shape the spots
// connector and logger already use. Pure and node-testable (see
// test-dxcluster.mjs), like js/psk.js, so it can be exercised without the
// connector's localStorage dependencies.

import { formatFrequency, inferBandFromFrequency } from "./utils.js";

const MODE_PATTERNS = [
  ["FT8", /\bFT8\b/i],
  ["FT4", /\bFT4\b/i],
  ["JS8", /\bJS8\b/i],
  ["PSK31", /\bPSK\s*31\b/i],
  ["RTTY", /\bRTTY\b/i],
  ["CW", /\bCW\b/i],
  ["FM", /\bFM\b/i],
  ["AM", /\bAM\b/i],
  ["USB", /\bUSB\b/i],
  ["LSB", /\bLSB\b/i],
  ["SSB", /\bSSB\b/i],
  ["DIGI", /\bDIGI(?:TAL)?\b/i],
];

export function inferDxMode(info) {
  const text = String(info || "");
  for (const [mode, pattern] of MODE_PATTERNS) {
    if (pattern.test(text)) return mode;
  }
  return "";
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

export function normalizeDxClusterSpot(rawSpot) {
  if (!rawSpot || typeof rawSpot !== "object") return null;

  const activator = normalizeDxCall(rawSpot.dx_call);
  const frequencyKHz = Number(rawSpot.frequency);
  if (!activator || !Number.isFinite(frequencyKHz) || frequencyKHz <= 0) {
    return null;
  }

  const frequencyHz = Math.round(frequencyKHz * 1000);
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

  return {
    id: `dx-${rawSpot.id || `${activator}-${rawSpot.de_call || ""}-${frequencyHz}-${rawSpot.time || ""}`}`,
    kind: "dx",
    activator,
    call: activator,
    frequencyHz,
    frequencyText: formatFrequency(frequencyHz),
    band: inferBandFromFrequency(frequencyHz),
    mode: inferDxMode(rawSpot.info),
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
