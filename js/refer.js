// refer.js — "5 dost refer karo, 1 FREE data cable" (dost ko app 7 din tak use karna hoga).
//   referrals/{friendUid}     {uid, code, name, days, createdAt, updatedAt}
//        code = referrer ke uid ke pehle 8 akshar. days = dost ke login-din (rules isse userPoints.totalLogins se match karwate hain).
//   referralRewards/{uid}     {uid, name, phone, email, address, city, pincode, status, createdAt}  — 5 dost pure hone par address
// Dost "pura" tab maana jata hai jab uske days >= 7 (7 alag din app khola). Vikaa Team bhejne se pehle ek baar khud check karti hai.
import { db } from "./firebase-config.js";
import {
  doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml, showToast, friendlyError, validateMobile } from "./common.js";
import { assertClean } from "./badwords.js";
import { claimDailyPoints } from "./points.js";

export const NEED_FRIENDS = 5, NEED_DAYS = 7;
const KEY = "vikaaRef";
const OLD_KEY = "vik" + "kaRef";

export const myCode = (uid) => String(uid).slice(0, 8);

/** Landing page par chalao: ?ref=CODE yaad rakho (login / register ke baad use hota hai). */
export function captureRef() {
  try {
    const c = new URLSearchParams(location.search).get("ref");
    if (c && /^[A-Za-z0-9]{8}$/.test(c)) localStorage.setItem(KEY, c);
  } catch (e) { /* ignore */ }
}
const savedRef = () => { try { return localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY); } catch (e) { return null; } };
const clearRef = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch (e) { /* ignore */ } };

const isNewAccount = (profile) => {
  const t = profile.createdAt;
  const ms = t && t.toMillis ? t.toMillis() : (t && t.seconds ? t.seconds * 1000 : null);
  return ms === null || Date.now() - ms < 3 * 24 * 3600 * 1000;
};
const firstName = (n) => String(n || "Dost").trim().split(/\s+/)[0].slice(0, 20);

export async function mountReferCard(el, user, profile) {
  if (!el) return;
  const code = myCode(user.uid);
  const link = new URL("../index.html", import.meta.url).href + "?ref=" + code;
  let days = 0, mine = null, friends = [], reward = null;
  try {
    await claimDailyPoints(user.uid);                           // aaj ka din ginti me aa jaye
    const up = await getDoc(doc(db, "userPoints", user.uid));
    days = up.exists() ? Number(up.data().totalLogins) || 0 : 0;

    const mineRef = doc(db, "referrals", user.uid);
    let ms = await getDoc(mineRef);
    const saved = savedRef();
    if (!ms.exists() && saved && saved !== code && isNewAccount(profile)) {
      await setDoc(mineRef, {
        uid: user.uid, code: saved, name: String(profile.name || user.displayName || "Dost").slice(0, 60),
        days: 0, createdAt: serverTimestamp()
      });
      ms = await getDoc(mineRef);
    }
    if (saved) clearRef();
    if (ms.exists()) {
      mine = ms.data();
      if (days > 0 && mine.days !== days) { await updateDoc(mineRef, { days, updatedAt: serverTimestamp() }); mine.days = days; }
    }
    const fs = await getDocs(query(collection(db, "referrals"), where("code", "==", code)));
    friends = fs.docs.map((d) => d.data()).sort((a, b) => (b.days || 0) - (a.days || 0));
    const rw = await getDoc(doc(db, "referralRewards", user.uid));
    reward = rw.exists() ? rw.data() : null;
  } catch (e) { console.warn("refer:", e); }

  const done = friends.filter((f) => (f.days || 0) >= NEED_DAYS).length;
  const waText = `Vikaa Studies app try karo! Padhai ke liye best app. Is link se join karo: ${link}`;

  let rewardHtml = "";
  if (reward && reward.status === "sent") rewardHtml = `<div class="cb-title" style="margin-top:10px;">✅ Aapki free data cable bhej di gayi hai!</div>${reward.note ? `<div class="cb-sub">${escapeHtml(reward.note)}</div>` : ""}`;
  else if (reward) rewardHtml = `<div class="cb-title" style="margin-top:10px;">🎉 Address mil gaya. Free cable jaldi bheji jayegi.</div>`;
  else if (done >= NEED_FRIENDS) rewardHtml = `<div class="cb-title" style="margin-top:10px;">🎁 Badhai! ${NEED_FRIENDS} dost pure ho gaye.</div>
      <button class="btn btn-primary" id="rfFill" style="margin-top:8px;width:auto;padding:10px 18px;">📦 Cable ka address bharo</button>`;

  const mineHtml = mine ? `<div class="cb-sub" style="margin-top:8px;">Aap dost ke refer se aaye ho. Aapke app use ke din: <b>${Math.min(mine.days || 0, NEED_DAYS)}/${NEED_DAYS}</b> (dost ko inaam tabhi milega jab aap ${NEED_DAYS} din app rakhoge).</div>` : "";
  const listHtml = friends.length
    ? `<div style="margin-top:8px;font-size:.84rem;color:#5a4a2a;">${friends.map((f) => `${escapeHtml(firstName(f.name))}: <b>${Math.min(f.days || 0, NEED_DAYS)}/${NEED_DAYS}</b> din`).join(" · ")}</div>`
    : "";

  el.innerHTML = `<div class="cable-card">
    <div class="cb-title">🤝 ${NEED_FRIENDS} dost refer karo, 1 FREE data cable pao</div>
    <div class="cb-sub">Dost app join kare aur <b>${NEED_DAYS} din tak</b> phone me rakhe/use kare. Pure hue dost: <b>${Math.min(done, NEED_FRIENDS)}/${NEED_FRIENDS}</b></div>
    <div class="cb-bar"><i style="width:${Math.round(Math.min(done, NEED_FRIENDS) * 100 / NEED_FRIENDS)}%"></i></div>
    ${listHtml}${mineHtml}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <a class="btn btn-primary" style="width:auto;padding:10px 16px;text-decoration:none;" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(waText)}">WhatsApp par bhejo</a>
      <button class="btn btn-outline" id="rfCopy" style="width:auto;padding:10px 16px;">Link copy karo</button>
    </div>${rewardHtml}</div>`;
  el.querySelector("#rfCopy").onclick = async () => {
    try { await navigator.clipboard.writeText(link); showToast("Link copy ho gaya ✅"); }
    catch (e) { window.prompt("Ye link dost ko bhejo:", link); }
  };
  const fill = el.querySelector("#rfFill");
  if (fill) fill.onclick = () => openRewardForm(user, profile, () => mountReferCard(el, user, profile));
}

function openRewardForm(user, profile, done) {
  const ov = document.createElement("div");
  ov.className = "overlay center";
  ov.innerHTML = `<div class="sheet" style="max-width:420px;">
    <div class="sheet-title">📦 Refer inaam: cable ka address</div>
    <div id="rwErr" class="auth-error hidden"></div>
    <form id="rwForm">
      <div class="field"><label>Poora address (ghar / gali / area)</label><textarea id="rwAddr" rows="3" maxlength="200" required></textarea></div>
      <div class="field"><label>Sheher</label><input type="text" id="rwCity" maxlength="60" required></div>
      <div class="field"><label>Pincode</label><input type="text" id="rwPin" inputmode="numeric" maxlength="6" required></div>
      <div class="field"><label>Mobile number (delivery ke liye)</label><input type="tel" id="rwPhone" maxlength="10" required value="${escapeHtml(profile.phone || "")}"></div>
      <div class="person-meta" style="margin-bottom:10px;">Aapka address aur number sirf cable bhejne ke liye use hoga, kisi aur ko nahi diya jayega.</div>
      <button type="submit" class="btn btn-primary" id="rwSave">Save karo</button>
      <button type="button" class="btn btn-outline" id="rwCancel" style="margin-top:10px;">Baad me</button>
    </form></div>`;
  document.body.appendChild(ov);
  const $ = (s) => ov.querySelector(s), close = () => ov.remove();
  const err = (m) => { $("#rwErr").textContent = m; $("#rwErr").classList.remove("hidden"); };
  $("#rwCancel").onclick = close;
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  $("#rwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const address = $("#rwAddr").value.trim(), city = $("#rwCity").value.trim(), pincode = $("#rwPin").value.trim(), phone = $("#rwPhone").value.trim();
    if (address.length < 10) return err("Poora address likho (kam se kam 10 akshar).");
    if (city.length < 2) return err("Sheher ka naam likho.");
    if (!/^\d{6}$/.test(pincode)) return err("6 ank ka sahi pincode likho.");
    if (!validateMobile(phone)) return err("Sahi 10 ank ka mobile number likho.");
    try { assertClean(address); assertClean(city); } catch (ex) { return err(friendlyError(ex)); }
    $("#rwSave").disabled = true;
    try {
      await setDoc(doc(db, "referralRewards", user.uid), {
        uid: user.uid, name: String(profile.name || user.displayName || "").slice(0, 80), phone,
        email: String(profile.email || user.email || "").slice(0, 120),
        address, city, pincode, status: "pending", createdAt: serverTimestamp()
      });
      showToast("Address save ho gaya ✅"); close(); done();
    } catch (ex) { err(friendlyError(ex)); $("#rwSave").disabled = false; }
  });
}
