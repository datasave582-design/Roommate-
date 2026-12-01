// offers.js — cable + refer cards sirf Home ke (Roommate) / Mission ke (Studies) bilkul neeche dikhao.
// Sirf show/hide karta hai; koi extra Firebase read/write nahi.
const el = document.getElementById("offerCards");
if (el) {
  let studyTab = "today";
  const home = document.getElementById("tab-home"), study = document.getElementById("tab-study");
  const sync = () => {
    const mode = document.body.dataset.mode;
    let show = true;                                   // landlord: hamesha
    if (home) show = mode === "study" ? studyTab === "today" && !(study && study.classList.contains("hidden")) : !home.classList.contains("hidden");
    el.classList.toggle("hidden", !show);
  };
  document.addEventListener("vikka:studytab", (e) => { studyTab = e.detail; sync(); });
  const mo = new MutationObserver(sync);
  mo.observe(document.body, { attributes: true, attributeFilter: ["data-mode"] });
  [home, study].forEach((n) => n && mo.observe(n, { attributes: true, attributeFilter: ["class"] }));
  sync();
}
