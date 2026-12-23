# Release Notes

## Unreleased

### DX Summit spot modes
- Spot modes are now inferred from the API `mode` field, expanded spot comments,
  and the US band plan (FT8/FT4/JS8 calling windows, sideband inference, and robust
  frequency-unit recovery) instead of showing "Unknown".
- The Spots mode filter understands the SSB/USB/LSB family and a DIGI family;
  new filter options: JS8, AM, RTTY, DIGI, PKT.

### Hamlib rig catalogue
- Catalogue refreshed from Hamlib 4.7.2 (rigCount 196 -> 198). A number of yaesu
  `ftx1*.c` source files are not fetchable at the tag (parse gaps), so those rigs
  may be missing from the build rather than genuinely retired upstream.

### CI workflow
- The Hamlib catalogue refresh workflow now only opens a PR when the refresh
  actually changes files.
