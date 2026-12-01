// offers.js — Home (Roommate) aur Studies "Mission" par:
//   1) upar: goal card (exam ki last date, bache din, syllabus progress bar)
//   2) neeche: free cable + refer cards
// Sirf show/hide aur display; koi extra Firebase read/write nahi (goal data study.js se aata hai).
const offers = document.getElementById("offerCards"), hero = document.getElementById("goalHero");
if (offers || hero) {
  let studyTab = "today", goal = null;
  const home = document.getElementById("tab-home"), study = document.getElementById("tab-study");
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const onHome = () => {
    const mode = document.body.dataset.mode;
    if (!home) return true;                            // landlord: hamesha
    return mode === "study" ? studyTab === "today" && !(study && study.classList.contains("hidden")) : !home.classList.contains("hidden");
  };
  function renderGoal() {
    if (!hero) return;
    if (!goal) { hero.innerHTML = ""; return; }
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let top = "", timeBar = "";
    if (goal.date) {
      const d = new Date(goal.date + "T00:00:00"), left = Math.round((d - t0) / 864e5);
      const nice = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
      top = left > 0 ? `<div class="gh-days"><b>${left}</b><span>din bache</span></div>`
        : left === 0 ? `<div class="gh-days"><b>Aaj</b><span>exam hai!</span></div>`
        : `<div class="gh-days"><b>✓</b><span>date nikal gayi</span></div>`;
      top = `<div class="gh-row">${top}<div class="gh-date">📅 Last date / exam<br><b>${esc(nice)}</b></div></div>`;
      if (goal.created && left > 0) {
        const total = d - goal.created, pass = Math.min(100, Math.max(0, Math.round(100 * (Date.now() - goal.created) / total)));
        if (total > 0) timeBar = `<div class="gh-lab"><span>Samay guzra</span><b>${pass}%</b></div><div class="gh-bar t"><i style="width:${pass}%"></i></div>`;
      }
    } else top = `<div class="gh-date">Exam ki date set nahi hai. Goal me date jodo.</div>`;
    hero.innerHTML = `<div class="gh-title">🎯 ${esc(goal.title)}<small>${esc(goal.exam || "")}</small></div>${top}
      <div class="gh-lab"><span>Syllabus progress</span><b>${goal.pct}%</b></div><div class="gh-bar"><i style="width:${goal.pct}%"></i></div>${timeBar}`;
  }
  const sync = () => {
    const show = onHome();
    if (offers) offers.classList.toggle("hidden", !show);
    if (hero) hero.classList.toggle("hidden", !show || !goal);
  };
  document.addEventListener("vikka:studytab", (e) => { studyTab = e.detail; sync(); });
  document.addEventListener("vikka:goal", (e) => { goal = e.detail; renderGoal(); sync(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderGoal(); sync(); } });   // din badalne par bache din sahi rahen
  const mo = new MutationObserver(sync);
  mo.observe(document.body, { attributes: true, attributeFilter: ["data-mode"] });
  [home, study].forEach((n) => n && mo.observe(n, { attributes: true, attributeFilter: ["class"] }));
  sync();
}
