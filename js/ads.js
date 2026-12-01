// ads.js — sponsored banners run by the Vikka Team (earnings). 
// Shows only while appConfig/features.adsEnabled is ON and an active ad exists for this placement.
// OFF / no ads => the slot is hidden (display:none) and the page looks exactly as it did before.
// Several ads rotate every 5 s. Placements: "home" | "room" | "study" | "landlord".
import { db, auth } from "./firebase-config.js";
import {
  doc, collection, query, where, onSnapshot, updateDoc, increment
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml } from "./common.js";

const safeUrl = (u, httpOk) => (httpOk ? /^https?:\/\//i : /^https:\/\//i).test(u || "") ? u : "";

export function mountAds(slot, placement) {
  let enabled = false, all = [], place = placement, timer = null, idx = 0;

  function render() {
    clearInterval(timer);
    const list = enabled ? all.filter((a) => (a.placements || []).includes(place)) : [];
    if (!list.length) { slot.classList.add("hidden"); slot.innerHTML = ""; return; }
    idx = 0;
    slot.innerHTML = `<span class="ad-tag">Ad</span>` + list.map((a, i) => {
      const img = safeUrl(a.imageUrl, false), link = safeUrl(a.linkUrl, true);
      const inner = `${img ? `<img class="ad-img" src="${escapeHtml(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <div class="ad-body"><div class="ad-title">${escapeHtml(a.title || "")}</div>${a.text ? `<div class="ad-text">${escapeHtml(a.text)}</div>` : ""}</div>`;
      const cls = `ad-item${i === 0 ? " show" : ""}${img ? " has-img" : ""}`;
      return link ? `<a class="${cls}" data-ad="${a.id}" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer sponsored">${inner}</a>` : `<div class="${cls}">${inner}</div>`;
    }).join("") + (list.length > 1 ? `<div class="ad-dots">${list.map((_, i) => `<i class="${i === 0 ? "on" : ""}"></i>`).join("")}</div>` : "");
    slot.classList.remove("hidden");
    slot.querySelectorAll("[data-ad]").forEach((el) => el.addEventListener("click", () => {
      if (auth.currentUser) updateDoc(doc(db, "ads", el.dataset.ad), { clicks: increment(1) }).catch(() => {});
    }));
    if (list.length > 1) {
      const items = slot.querySelectorAll(".ad-item"), dots = slot.querySelectorAll(".ad-dots i");
      timer = setInterval(() => {
        items[idx].classList.remove("show"); dots[idx].classList.remove("on");
        idx = (idx + 1) % items.length;
        items[idx].classList.add("show"); dots[idx].classList.add("on");
      }, 5000);
    }
  }

  const u1 = onSnapshot(doc(db, "appConfig", "features"), (s) => { enabled = s.exists() && s.data().adsEnabled === true; render(); }, () => { enabled = false; render(); });
  const u2 = onSnapshot(query(collection(db, "ads"), where("active", "==", true)),
    (snap) => { all = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)); render(); },
    () => { all = []; render(); });
  return { setPlacement(p) { place = p; render(); }, destroy() { clearInterval(timer); u1(); u2(); } };
}
