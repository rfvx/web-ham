// Spots mini-app — the combined POTA activator and DX Summit cluster spot list,
// its filters, and the click-to-tune action.
//
// Constraints worth knowing before changing anything here:
//
// - The filter text and the band/mode selections live on the spots CONNECTOR,
//   not here, because the map app renders the same filtered list and cannot
//   import this module. This app calls the setters; both read the connector's
//   filtered views.
//
// - The band/mode selects have a "follow the radio" option. That is resolved to
//   a concrete band/mode here before being handed to the connector, so the
//   connector never has to know the concept exists.
//
// - Clicking a spot stages a tune on the cat connector and dispatches bus
//   "prefill-log" for the logger, rather than reaching into either.
//
// - The 60-second refresh skips while the document is hidden. POTA's API is
//   volunteer-run and this used to poll it from every backgrounded tab.
import { escapeHtml, inferBandFromFrequency } from "../../utils.js";
import { appendSerialLog } from "../../serial-log.js";

function buildSpotSummary(spot) {
  const ageMinutes = spot.spotTime ? Math.max(0, Math.round((Date.now() - spot.spotTime.getTime()) / 60000)) : null;
  const parts = [
    ageMinutes === null ? null : `${ageMinutes}m ago`,
    spot.count ? `${spot.count} QSOs` : null,
    spot.spotter ? `spotter ${spot.spotter}` : null,
    spot.kind !== "dx" && spot.source ? `source ${spot.source}` : null
  ].filter(Boolean);
  const comment = spot.comments ? ` ${spot.comments}` : "";
  return `${parts.join(" | ")}${comment}`.trim();
}

function newestFirst(a, b) {
  return (b.spotTime?.getTime() || 0) - (a.spotTime?.getTime() || 0);
}

function normalizeSpotSource(value) {
  return value === "pota" || value === "dx" ? value : "all";
}

function selectVisibleSpots(potaSpots, dxSpots, source, limit = 40) {
  if (source === "pota") return potaSpots.slice(0, limit);
  if (source === "dx") return dxSpots.slice(0, limit);

  const perSource = Math.floor(limit / 2);
  const selected = [
    ...potaSpots.slice(0, perSource),
    ...dxSpots.slice(0, perSource)
  ];
  if (selected.length < limit) {
    const remaining = [
      ...potaSpots.slice(perSource),
      ...dxSpots.slice(perSource)
    ].sort(newestFirst);
    selected.push(...remaining.slice(0, limit - selected.length));
  }
  return selected.sort(newestFirst);
}

export default {
  id: "spots",
  title: "Clusters",
  mount(panelEl, ctx) {
    const { cat, spots, bus } = ctx;

    const els = {
      potaFilter: panelEl.querySelector("#pota-filter"),
      sourceFilter: panelEl.querySelector("#spots-source-filter"),
      spotsBandFilter: panelEl.querySelector("#spots-band-filter"),
      spotsModeFilter: panelEl.querySelector("#spots-mode-filter"),
      potaSpotList: panelEl.querySelector("#pota-spot-list"),
      refreshPotaBtn: panelEl.querySelector("#refresh-pota-btn"),
      potaStatus: panelEl.querySelector("#pota-status"),
      // Shared element outside #tab-spots — same dual-query pattern
      // js/apps/satellites/index.js and js/apps/audio-macros/index.js use
      // for #serial-log.
    };

    let spotSource = normalizeSpotSource(localStorage.getItem("webham.spotSource"));

    function updateSourceButtons() {
      els.sourceFilter?.querySelectorAll("button[data-spot-source]").forEach((button) => {
        const active = button.dataset.spotSource === spotSource;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }

    function renderSpots() {
      const filteredSpots = selectVisibleSpots(
        spots.getFilteredPotaSpots(),
        spots.getFilteredDxSpots(),
        spotSource
      );
      if (!filteredSpots.length) {
        els.potaSpotList.innerHTML = '<div class="empty-state">No spots match the current filter.</div>';
        return;
      }

      els.potaSpotList.innerHTML = filteredSpots
        .map((spot) => {
          const isDx = spot.kind === "dx";
          const source = isDx ? "DX" : "POTA";
          const meta = isDx
            ? [spot.locationDesc || "Unknown DXCC", spot.band || "Unknown Band"]
            : [
                spot.reference || "No Ref",
                spot.parkName || "Unnamed Park",
                spot.locationDesc || "Unknown Area",
                spot.grid || "No Grid"
              ];

          return `
            <article class="spot-card">
              <div class="spot-card-header">
                <div class="spot-title">
                  <strong>${escapeHtml(spot.activator)}</strong>
                  <span class="badge muted">${escapeHtml(spot.mode || "Unknown")}</span>
                  <span class="badge muted">${source}</span>
                </div>
                <span>${escapeHtml(spot.frequencyText)}</span>
              </div>
              <div class="spot-meta">
                ${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
              </div>
              <p>${escapeHtml(buildSpotSummary(spot))}</p>
              <div class="spot-actions">
                <button type="button" class="secondary" data-action="spot-tune" data-spot-id="${escapeHtml(spot.id)}">Tune + Prefill</button>
                <button type="button" class="secondary" data-action="spot-fill" data-spot-id="${escapeHtml(spot.id)}">Prefill Log Only</button>
              </div>
            </article>
          `;
        })
        .join("");
    }

    async function handleSpotClick(event) {
      const button = event.target.closest("[data-spot-id]");
      if (!button) {
        return;
      }

      const spot = spots.getSpotById(button.dataset.spotId);
      if (!spot) {
        return;
      }

      if (button.dataset.action === "spot-fill") {
        bus.dispatchEvent(new CustomEvent("prefill-log", { detail: spot }));
        appendSerialLog(`Prefilled the log for ${spot.activator}.`);
        return;
      }

      await tuneAndPrefillSpot(spot);
    }

    async function tuneAndPrefillSpot(spot) {
      bus.dispatchEvent(new CustomEvent("prefill-log", { detail: spot }));
      cat.stageTune(spot.frequencyHz, spot.mode);

      if (cat.isConnected()) {
        await cat.setFrequency(cat.getStagedFrequency());
        // DX Summit does not always carry a mode. Leave the rig's current mode
        // alone rather than applying whatever was staged by the previous spot.
        if (spot.mode) await cat.setMode();
        appendSerialLog(`Tuned to ${spot.activator} on ${spot.frequencyText} and prefilled the log.`);
      } else {
        const modeNote = spot.mode ? ` / ${spot.mode}` : "";
        appendSerialLog(`Radio not connected, but staged ${spot.frequencyText}${modeNote} and prefilled the log for ${spot.activator}.`);
      }
    }

    let potaError = null;
    let dxError = null;

    function updateStatus() {
      if (!els.potaStatus) {
        return;
      }

      const counts = `POTA ${spots.getPotaSpots().length} · DX ${spots.getDxSpots().length}`;
      const error = dxError || potaError;
      els.potaStatus.textContent = error ? `${counts} · feed error` : counts;
      els.potaStatus.title = error ? (error.message || String(error)) : "";
    }

    async function refreshSpots(force = false) {
      if (els.refreshPotaBtn) {
        els.refreshPotaBtn.disabled = true;
      }
      if (els.potaStatus) {
        els.potaStatus.textContent = force ? "Refreshing spots" : "Loading spots";
      }

      try {
        await Promise.all([spots.fetchPotaSpots(force), spots.fetchDxSpots(force)]);
      } finally {
        if (els.refreshPotaBtn) {
          els.refreshPotaBtn.disabled = false;
        }
        updateStatus();
      }
    }

    // The Band/Mode selects' "Radio" option means "whatever the connected
    // rig is currently on" — resolved here (against the cat connector) into
    // a concrete band/mode string before it's pushed to the spots connector,
    // which only ever deals in concrete filter values. Falls back to no
    // filter on that dimension when the rig isn't connected/has no reading
    // yet, rather than silently showing an empty list with no explanation.
    function applyBandModeFilters() {
      const bandSel = els.spotsBandFilter?.value || "";
      const modeSel = els.spotsModeFilter?.value || "";
      const band = bandSel === "radio" ? inferBandFromFrequency(cat.getFrequency()) : bandSel;
      const mode = modeSel === "radio" ? cat.getMode() : modeSel;
      spots.setBandFilter(band);
      spots.setModeFilter(mode);
      renderSpots();
      bus.dispatchEvent(new CustomEvent("spots-filter-changed"));
    }

    function handleSpotsChanged() {
      renderSpots();
      updateStatus();
    }

    // ====== Wiring ======
    els.potaFilter?.addEventListener("input", () => {
      spots.setSpotFilter(els.potaFilter.value.trim().toLowerCase());
      renderSpots();
      // js/apps/map/index.js's own bus.addEventListener("spots-filter-changed", ...)
      // runs the real renderMap() re-render on this event.
      bus.dispatchEvent(new CustomEvent("spots-filter-changed"));
    });
    els.spotsBandFilter?.addEventListener("change", applyBandModeFilters);
    els.spotsModeFilter?.addEventListener("change", applyBandModeFilters);
    // Keep a "Radio" filter live as the rig retunes — re-resolve on every
    // frequency/mode update, but only while that select is actually on
    // "radio" (cheap no-op otherwise).
    cat.addEventListener("frequency", () => {
      if (els.spotsBandFilter?.value === "radio") applyBandModeFilters();
    });
    cat.addEventListener("mode", () => {
      if (els.spotsModeFilter?.value === "radio") applyBandModeFilters();
    });
    els.sourceFilter?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-spot-source]");
      if (!button) return;
      spotSource = normalizeSpotSource(button.dataset.spotSource);
      localStorage.setItem("webham.spotSource", spotSource);
      updateSourceButtons();
      renderSpots();
    });
    els.potaSpotList?.addEventListener("click", handleSpotClick);
    els.refreshPotaBtn?.addEventListener("click", () => { void refreshSpots(true); });
    // Map app's marker popup dispatches this; single owner of tuneAndPrefillSpot logic.
    bus.addEventListener("tune-and-prefill-spot", (e) => tuneAndPrefillSpot(e.detail));

    // Each feed owns its own event; the app renders both lists together and
    // keeps per-feed errors so one failing source does not hide the other.
    spots.addEventListener("pota", (event) => {
      potaError = event.detail?.error || null;
      handleSpotsChanged();
    });
    spots.addEventListener("dx", (event) => {
      dxError = event.detail?.error || null;
      handleSpotsChanged();
    });

    updateSourceButtons();
    renderSpots();
    void refreshSpots();

    // Both feeds are refreshed on the same 60-second cadence. Skip the poll
    // while the document is hidden and catch up once on the way back, so a
    // backgrounded WebHam costs POTA and DX Summit nothing.
    const SPOTS_POLL_MS = 60000;
    let lastRefresh = Date.now();
    const refresh = () => {
      lastRefresh = Date.now();
      void refreshSpots(true);
    };
    window.setInterval(() => {
      if (document.hidden) return;
      refresh();
    }, SPOTS_POLL_MS);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - lastRefresh >= SPOTS_POLL_MS) refresh();
    });
  }
};
