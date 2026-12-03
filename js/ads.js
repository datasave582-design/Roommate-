// ads.js — sponsored banners run by the Vikaa Team (earnings).
// Shows only while appConfig/features.adsEnabled is ON and an active ad exists for this placement.
// OFF / no ads => the slot is hidden (display:none) and the page looks exactly as it did before.
// Team can run MANY ads together; they rotate every 5 s. Placements: "home" | "room" | "study" | "landlord".
// Each ad can have: image (uploaded file or link), website link (tap the banner), and a direct "Order karo" button.
import { db, auth } from "./firebase-config.js";
import {
  doc, collection, query, where, onSnapshot, updateDoc, increment
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml } from "./common.js";
import { openAdOrder } from "./ad-orders.js";

const safeUrl = (u, httpOk) => (httpOk ? /^https?:\/\//i : /^https:\/\//i).test(u || "") ? u : "";
const safeImg = (a) => (typeof a.imageData === "string" && /^data:image\/(jpeg|png|webp);base64,/i.test(a.imageData)) ? a.imageData : safeUrl(a.imageUrl, false);

export function mountAds(slot, placement) {
  let enabled = false, all = [], place = placement, timer = null, idx = 0, holdUntil = 0;

  function render() {
    clearInterval(timer);
    const list = enabled ? all.filter((a) => (a.placements || []).includes(place)) : [];
    if (!list.length) { slot.classList.add("hidden"); slot.innerHTML = ""; return; }
    idx = 0;
    slot.innerHTML = `<span class="ad-tag">Ad</span>` + list.map((a, i) => {
      const img = safeImg(a), link = safeUrl(a.linkUrl, true), canOrder = a.orderEnabled === true;
      const inner = `${img ? `<img class="ad-img" src="${escapeHtml(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <div class="ad-body"><div class="ad-title">${escapeHtml(a.title || "")}</div>${a.text ? `<div class="ad-text">${escapeHtml(a.text)}</div>` : ""}${a.price ? `<div class="ad-price">${escapeHtml(a.price)}</div>` : ""}</div>`;
      const main = link
        ? `<a class="ad-main" data-ad="${a.id}" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer sponsored">${inner}</a>`
        : `<div class="ad-main">${inner}</div>`;
      const actions = (canOrder || link) ? `<div class="ad-actions">
          ${canOrder ? `<button type="button" class="ad-btn ad-btn-order" data-order="${a.id}">🛒 Order karo</button>` : ""}
          ${link ? `<a class="ad-btn ad-btn-site" data-ad="${a.id}" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer sponsored">🌐 Website</a>` : ""}
        </div>` : "";
      return `<div class="ad-item${i === 0 ? " show" : ""}${img ? " has-img" : ""}">${main}${actions}</div>`;
    }).join("") + (list.length > 1 ? `<div class="ad-dots">${list.map((_, i) => `<i class="${i === 0 ? "on" : ""}"></i>`).join("")}</div>` : "");
    slot.classList.remove("hidden");

    slot.querySelectorAll("[data-ad]").forEach((el) => el.addEventListener("click", () => {
      if (auth.currentUser) updateDoc(doc(db, "ads", el.dataset.ad), { clicks: increment(1) }).catch(() => {});
    }));
    slot.querySelectorAll("[data-order]").forEach((el) => el.addEventListener("click", () => {
      const ad = all.find((x) => x.id === el.dataset.order);
      if (ad) openAdOrder(ad);
    }));
    ["touchstart", "mouseenter", "focusin"].forEach((ev) => slot.addEventListener(ev, () => { holdUntil = Date.now() + 8000; }, { passive: true }));

    if (list.length > 1) {
      const items = slot.querySelectorAll(".ad-item"), dots = slot.querySelectorAll(".ad-dots i");
      timer = setInterval(() => {
        if (Date.now() < holdUntil || document.querySelector(".overlay .sheet")) return;   // order karte waqt / chhute waqt na ghume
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
