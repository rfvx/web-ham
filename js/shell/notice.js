// Experimental notice strip — shell chrome that sits above the top strip and
// belongs to no tab. The markup ships statically in index.html; this module
// reveals it and remembers whether the operator hid it.
//
// Hiding swaps the full-width strip for a small yellow "Show Banner" control
// at the top-right of the top strip. The choice persists in localStorage so
// the strip does not reappear on every visit after it has been dismissed
// once.

const HIDDEN_KEY = "webham.noticeHidden";

export function mountNotice() {
  const el = document.querySelector("#wh-notice");
  const hideBtn = document.querySelector("#wh-notice-hide");
  const showBtn = document.querySelector("#wh-notice-show");
  if (!el) return;

  function setHidden(hidden) {
    el.hidden = hidden;
    if (showBtn) showBtn.hidden = !hidden;
    hideBtn?.setAttribute("aria-expanded", hidden ? "false" : "true");
    showBtn?.setAttribute("aria-expanded", hidden ? "false" : "true");
    try {
      if (hidden) {
        localStorage.setItem(HIDDEN_KEY, "1");
      } else {
        localStorage.removeItem(HIDDEN_KEY);
      }
    } catch { /* storage unavailable — hide for this visit only */ }
  }

  let hidden = false;
  try {
    hidden = localStorage.getItem(HIDDEN_KEY) === "1";
  } catch { /* storage unavailable — show the banner */ }

  setHidden(hidden);
  hideBtn?.addEventListener("click", () => setHidden(true));
  showBtn?.addEventListener("click", () => setHidden(false));
}
