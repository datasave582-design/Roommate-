// cable.js — "FREE C-to-C fast charging data cable" offer (pehle 50 students; Vikka Team limit / ON-OFF badal sakti hai).
//   cableCounter/main        {count, updatedAt}   — kitne students claim kar chuke (public read, landing page par dikhta hai)
//   cableClaims/{uid}        {uid, number, name, phone, email, status, address, city, pincode, note, createdAt}
// Race-safe: counter + claim EK transaction me likhte hain, Firestore rules dono ko cross-check karte hain
// (number == naya count, team ki limit, ek uid = ek claim). Har role ke liye (Room Admin, Student Corner, PG/Malik).
import { db } from "./firebase-config.js";
import {
  doc, getDoc, onSnapshot, runTransaction, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml, showToast, friendlyError, validateMobile } from "./common.js";
import { assertClean } from "./badwords.js";

export const CABLE_NAME = "C-to-C fast charging data cable";
export const DEFAULT_LIMIT = 50;   // appConfig/cable na ho to pehle 50 students (rules me bhi yahi)
export const NEED_DAYS = 7;        // cable tab milti hai jab student 7 din app use kare
const offerRef = () => doc(db, "appConfig", "cable");
const counterRef = () => doc(db, "cableCounter", "main");
const claimRef = (uid) => doc(db, "cableClaims", uid);

/**
 * Offer ki sthiti: appConfig/cable {enabled, limit}. Doc na ho to offer ON aur SABKE liye (limit 0 = koi seema nahi).
 * Return {enabled, limit, left}  (left = null jab limit nahi). Error me null.
 */
export async function getCableOffer() {
  try {
    const [o, c] = await Promise.all([getDoc(offerRef()), getDoc(counterRef())]);
    const enabled = !o.exists() || o.data().enabled !== false;
    const limit = o.exists() ? Number(o.data().limit) || 0 : DEFAULT_LIMIT;
    const used = c.exists() ? Number(c.data().count) || 0 : 0;
    return { enabled, limit, used, left: limit > 0 ? Math.max(0, limit - used) : null };
  } catch (e) { return null; }
}

/** User ko number do (1, 2, 3…). Pehle se claim hai to wahi number; offer band / seat khatam to 0. */
export async function claimCable(user, profile) {
  return runTransaction(db, async (tx) => {
    const [c, mine, o] = await Promise.all([tx.get(counterRef()), tx.get(claimRef(user.uid)), tx.get(offerRef())]);
    if (mine.exists()) return mine.data().number;
    const enabled = !o.exists() || o.data().enabled !== false;
    const limit = o.exists() ? Number(o.data().limit) || 0 : DEFAULT_LIMIT;
    if (!enabled) return 0;
    const n = (c.exists() ? Number(c.data().count) || 0 : 0) + 1;
    if (limit > 0 && n > limit) return 0;
    tx.set(counterRef(), { count: n, updatedAt: serverTimestamp() });
    tx.set(claimRef(user.uid), {
      uid: user.uid, number: n,
      name: String(profile.name || user.displayName || "").slice(0, 80),
      phone: String(profile.phone || "").slice(0, 15),
      email: String(profile.email || user.email || "").slice(0, 120),
      status: "pending", createdAt: serverTimestamp()
    });
    return n;
  });
}

export const listenMyClaim = (uid, cb) =>
  onSnapshot(claimRef(uid), (s) => cb(s.exists() ? s.data() : null), () => cb(null));

export function saveCableAddress(uid, { address, city, pincode, phone }) {
  assertClean(address); assertClean(city);
  return updateDoc(claimRef(uid), { address, city, pincode, phone, updatedAt: serverTimestamp() });
}

// New accounts only (last 3 days) auto-claim — "join karne par". Old accounts don't suddenly grab seats.
const isNewAccount = (profile) => {
  const t = profile.createdAt;
  const ms = t && t.toMillis ? t.toMillis() : (t && t.seconds ? t.seconds * 1000 : null);
  return ms === null || Date.now() - ms < 3 * 24 * 3600 * 1000;
};

/**
 * Student dashboard banner. `el` = empty div. Handles: auto-claim for a new student, address form,
 * "sent" status. Shows nothing if the student has no claim and the offer is over / account is old.
 */
export function mountCableBanner(el, user, profile) {
  let claim = undefined, tried = false, days = 0;
  getDoc(doc(db, "userPoints", user.uid)).then((s) => { if (s.exists()) { days = Number(s.data().totalLogins) || 0; render(); } }).catch(() => {});

  async function ensureClaim() {
    if (tried || claim !== null || !isNewAccount(profile)) return;
    tried = true;
    try { await claimCable(user, profile); } catch (e) { console.warn("cable:", e); }
  }

  function render() {
    if (!claim) { el.innerHTML = ""; return; }
    const hasAddr = !!claim.address;
    const dayLine = `<div class="cb-sub">📅 Cable tab bheji jayegi jab aap <b>${NEED_DAYS} din roz</b> app use karoge. Abhi: <b>${Math.min(days, NEED_DAYS)}/${NEED_DAYS}</b> din.</div><div class="cb-bar"><i style="width:${Math.round(Math.min(days, NEED_DAYS) * 100 / NEED_DAYS)}%"></i></div>`;
    let body;
    if (claim.status === "sent") {
      body = `<div class="cb-title">✅ Aapki free fast data cable bhej di gayi hai!</div>
        <div class="cb-sub">${claim.note ? escapeHtml(claim.note) : "Jaldi hi aapko mil jayegi."}</div>`;
    } else if (hasAddr) {
      body = `<div class="cb-title">🎉 Aapka free cable number — #${claim.number}</div>
        <div class="cb-sub">Address mil gaya (${escapeHtml(claim.city)} - ${escapeHtml(claim.pincode)}). Free ${CABLE_NAME} milegi.</div>${dayLine}
        <button class="btn-text" id="cbEdit">Address badlo</button>`;
    } else {
      body = `<div class="cb-title">🎁 Badhai ho! Aapka free cable number — #${claim.number}</div>
        <div class="cb-sub">Aapko <b>FREE ${CABLE_NAME}</b> milegi. Bhejne ke liye apna address bharo.</div>${dayLine}
        <button class="btn btn-primary" id="cbFill" style="margin-top:10px;width:auto;padding:10px 18px;">📦 Address bharo</button>`;
    }
    el.innerHTML = `<div class="cable-card">${body}</div>`;
    const open = el.querySelector("#cbFill") || el.querySelector("#cbEdit");
    if (open) open.onclick = openForm;
  }

  function openForm() {
    const ov = document.createElement("div");
    ov.className = "overlay center";
    ov.innerHTML = `<div class="sheet" style="max-width:420px;">
      <div class="sheet-title">📦 Free cable ka address</div>
      <div id="cbErr" class="auth-error hidden"></div>
      <form id="cbForm">
        <div class="field"><label>Poora address (ghar / gali / area)</label><textarea id="cbAddr" rows="3" maxlength="200" required>${escapeHtml(claim.address || "")}</textarea></div>
        <div class="field"><label>Sheher</label><input type="text" id="cbCity" maxlength="60" required value="${escapeHtml(claim.city || "")}"></div>
        <div class="field"><label>Pincode</label><input type="text" id="cbPin" inputmode="numeric" maxlength="6" required value="${escapeHtml(claim.pincode || "")}"></div>
        <div class="field"><label>Mobile number (delivery ke liye)</label><input type="tel" id="cbPhone" maxlength="10" required value="${escapeHtml(claim.phone || profile.phone || "")}"></div>
        <div class="person-meta" style="margin-bottom:10px;">Aapka address aur number sirf cable bhejne ke liye use hoga, kisi aur ko nahi diya jayega.</div>
        <button type="submit" class="btn btn-primary" id="cbSave">Save karo</button>
        <button type="button" class="btn btn-outline" id="cbCancel" style="margin-top:10px;">Baad me</button>
      </form></div>`;
    document.body.appendChild(ov);
    const $ = (s) => ov.querySelector(s), close = () => ov.remove();
    const err = (m) => { $("#cbErr").textContent = m; $("#cbErr").classList.remove("hidden"); };
    $("#cbCancel").onclick = close;
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    $("#cbForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const address = $("#cbAddr").value.trim(), city = $("#cbCity").value.trim(), pincode = $("#cbPin").value.trim(), phone = $("#cbPhone").value.trim();
      if (address.length < 10) return err("Poora address likho (kam se kam 10 akshar).");
      if (city.length < 2) return err("Sheher ka naam likho.");
      if (!/^\d{6}$/.test(pincode)) return err("6 ank ka sahi pincode likho.");
      if (!validateMobile(phone)) return err("Sahi 10 ank ka mobile number likho.");
      $("#cbSave").disabled = true;
      try { await saveCableAddress(user.uid, { address, city, pincode, phone }); showToast("Address save ho gaya ✅"); close(); }
      catch (ex) { err(friendlyError(ex)); $("#cbSave").disabled = false; }
    });
  }

  return listenMyClaim(user.uid, async (c) => {
    const first = claim === undefined;
    claim = c;
    render();
    if (first && !c) ensureClaim();   // claim doc ban-ne par snapshot khud render kar dega
  });
}
