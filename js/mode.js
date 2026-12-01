// mode.js — "Roommate" / "Studies" switch so room hisaab and padhai never get mixed.
// The choice is remembered on this device.
const KEY = "roommate_mode";

export function initModeSwitch(onChange, defaultMode = "room") {
  const btns = document.querySelectorAll(".mode-switch [data-mode]");
  const apply = (mode, save) => {
    document.body.dataset.mode = mode;
    btns.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    if (save) { try { localStorage.setItem(KEY, mode); } catch (e) { /* private mode */ } }
    onChange(mode);
  };
  btns.forEach((b) => b.addEventListener("click", () => apply(b.dataset.mode, true)));
  // First visit: use defaultMode (Student Corner without a room opens in Studies). Afterwards: remembered choice.
  let saved = defaultMode;
  try { const v = localStorage.getItem(KEY); if (v === "study" || v === "room") saved = v; } catch (e) { /* ignore */ }
  apply(saved, false);
  return { setMode: (mode) => apply(mode, true) };
}
