// ad-orders.js — student ad par "Order karo" dabata hai: naam, mobile, address aur location apne aap bhar jaate hain,
// ek click me order Vikka Team ke paas pahunch jata hai (adOrders/{id}). Team ko naam, mobile, address aur
// Google Maps location milti hai.
import { db, auth, ROOT_PATH } from "./firebase-config.js";
import {
  doc, getDoc, updateDoc, addDoc, collection, query, where, limit, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml, friendlyError, validateMobile } from "./common.js";
import { findBadWord, BAD_MSG } from "./badwords.js";

export const ORDER_STATUS = {
  new: ["🆕 Naya order", "pill-orange"],
  confirmed: ["✅ Confirm", "pill-green"],
  delivered: ["📦 Mil gaya", "pill-green"],
  cancelled: ["❌ Cancel", "pill-red"]
};

let lastOrderAt = 0;   // spam se bachne ke liye: 20 second me ek hi order

const fmtDate = (ts) => (ts && ts.toDate)
  ? ts.toDate().toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
  : "abhi";

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  });
}

// Best-effort: location se address ka andaza (OpenStreetMap). Sirf khali dabbe bharta hai; student badal sakta hai.
async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&accept-language=en&lat=${lat}&lon=${lng}`,
      { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = await r.json(), a = j.address || {};
    const city = a.city || a.town || a.village || a.county || a.state_district || "";
    const road = [a.house_number, a.road, a.neighbourhood || a.suburb, a.village].filter(Boolean).join(", ");
    return { address: road || (j.display_name || "").split(",").slice(0, 3).join(","), city, pincode: /^\d{6}$/.test(a.postcode || "") ? a.postcode : "" };
  } catch (e) { return null; }
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

async function loadSaved(user) {
  const out = { name: user.displayName || "", phone: "", email: user.email || "", address: "", city: "", pincode: "" };
  try {
    const u = (await getDoc(doc(db, "users", user.uid))).data() || {};
    out.name = u.name || out.name; out.phone = u.phone || ""; out.email = u.email || out.email;
    out.address = u.address || ""; out.city = u.city || ""; out.pincode = u.pincode || "";
  } catch (e) { /* ignore */ }
  if (!out.address) {   // free cable ke liye pehle se bhara address ho to wahi use karo
    try {
      const c = (await getDoc(doc(db, "cableClaims", user.uid))).data();
      if (c && c.address) { out.address = c.address; out.city = c.city || out.city; out.pincode = c.pincode || out.pincode; out.phone = out.phone || c.phone || ""; }
    } catch (e) { /* ignore */ }
  }
  return out;
}

function overlay(html) {
  const ov = document.createElement("div");
  ov.className = "overlay center";
  ov.innerHTML = `<div class="sheet" style="max-width:440px;">${html}</div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  return { ov, close, $: (s) => ov.querySelector(s) };
}

function loginSheet(ad) {
  const { $, close } = overlay(`
    <div class="sheet-title">🛒 ${escapeHtml(ad.title || "Order")}</div>
    <p class="person-meta" style="margin-bottom:14px;">Order dene ke liye pehle login ya account banayein. Aapka naam, mobile aur address apne aap bhar jayega.</p>
    <a class="btn btn-primary" href="${escapeHtml(ROOT_PATH + "index.html")}" style="display:block;text-align:center;text-decoration:none;">Login / Register</a>
    <button type="button" class="btn btn-outline" id="odX" style="margin-top:10px;">Baad me</button>`);
  $("#odX").onclick = close;
}

export async function openAdOrder(ad) {
  const user = auth.currentUser;
  if (!user) return loginSheet(ad);

  const { $, close } = overlay("");
  const sheet = $(".sheet");
  let pos = null;
  const saved = { name: user.displayName || "", phone: "", email: user.email || "", address: "", city: "", pincode: "" };

  try {
  sheet.innerHTML = `
    <div class="sheet-title">🛒 ${escapeHtml(ad.title || "Order")}</div>
    ${ad.price ? `<div class="ord-price">${escapeHtml(ad.price)}</div>` : ""}
    <div id="odErr" class="auth-error hidden"></div>
    <form id="odForm" novalidate>
      <div class="field"><label>Naam</label><input type="text" id="odName" maxlength="80" required value="${escapeHtml(saved.name)}"></div>
      <div class="field"><label>Mobile number</label><input type="tel" id="odPhone" maxlength="10" inputmode="numeric" required></div>
      <div class="ord-loc" id="odLoc">📍 Location le rahe hain… (permission "Allow" karein)</div>
      <div class="field"><label>Poora address</label><textarea id="odAddr" rows="3" maxlength="250" required placeholder="Ghar / gali / area"></textarea></div>
      <div style="display:flex;gap:10px;">
        <div class="field" style="flex:1;"><label>Sheher</label><input type="text" id="odCity" maxlength="60" required></div>
        <div class="field" style="flex:1;"><label>Pincode</label><input type="text" id="odPin" maxlength="6" inputmode="numeric" required></div>
      </div>
      <div style="display:flex;gap:10px;">
        <div class="field" style="width:90px;"><label>Quantity</label><input type="number" id="odQty" min="1" max="20" value="1"></div>
        <div class="field" style="flex:1;"><label>Note (optional)</label><input type="text" id="odNote" maxlength="200" placeholder="Jaise: size / color / time"></div>
      </div>
      <button type="submit" class="btn btn-primary" id="odGo">✅ Order confirm karo</button>
      <button type="button" class="btn btn-outline" id="odCancel" style="margin-top:10px;">Band karo</button>
    </form>
    <div style="margin-top:14px;"><button type="button" class="btn-text" id="odHist">📦 Meri pichhli orders dekho</button><div id="odHistBox" class="ord-hist hidden"></div></div>`;
  } catch (e) { sheet.innerHTML = `<p>Order sheet nahi khul payi.</p><button class="btn btn-outline" id="odX">Band karo</button>`; sheet.querySelector("#odX").onclick = close; return; }

  // naam / mobile / address pehle se save ho to apne aap bhar do (form pehle hi dikh chuka hai, isliye yahan atakne ka darr nahi)
  const fillSaved = async () => {
    const got = await withTimeout(loadSaved(user), 8000);
    if (!got || !document.body.contains(sheet)) return;
    Object.assign(saved, got);
    const set = (id, v) => { const el = sheet.querySelector(id); if (el && !el.value.trim() && v) el.value = v; };
    set("#odName", saved.name); set("#odPhone", saved.phone); set("#odAddr", saved.address); set("#odCity", saved.city); set("#odPin", saved.pincode);
  };

  const q = (s) => sheet.querySelector(s);
  const err = (m) => { q("#odErr").textContent = m; q("#odErr").classList.remove("hidden"); q("#odErr").scrollIntoView({ block: "nearest" }); };
  q("#odCancel").onclick = close;

  // ---- location apne aap ----
  const locBox = q("#odLoc");
  const savedP = fillSaved();   // saved address aur location saath-saath; geocode saved data ke baad hi khali dabbe bharta hai
  async function fetchLoc() {
    locBox.textContent = "📍 Location le rahe hain… (permission \"Allow\" karein)";
    pos = await getPosition();
    if (!pos) {
      locBox.innerHTML = `📍 Location nahi mili — address zaroor likhein. <button type="button" class="btn-text" id="odRetry">Dobara try</button>`;
      const r = q("#odRetry"); if (r) r.onclick = fetchLoc;
      return;
    }
    locBox.innerHTML = `✅ Location mil gayi (±${pos.acc || "?"} m) — Vikka Team ko map par dikhegi.`;
    await savedP;
    if (!q("#odAddr").value.trim() || !q("#odCity").value.trim() || !q("#odPin").value.trim()) {
      const g = await reverseGeocode(pos.lat, pos.lng);
      if (g && document.body.contains(sheet)) {
        if (!q("#odAddr").value.trim() && g.address) q("#odAddr").value = g.address;
        if (!q("#odCity").value.trim() && g.city) q("#odCity").value = g.city;
        if (!q("#odPin").value.trim() && g.pincode) q("#odPin").value = g.pincode;
        locBox.innerHTML += `<br><span class="person-meta">Address location se bhara gaya hai — ek baar check kar lein.</span>`;
      }
    }
  }
  fetchLoc();

  // ---- purani orders ----
  q("#odHist").onclick = async () => {
    const box = q("#odHistBox");
    if (!box.classList.contains("hidden")) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden"); box.textContent = "Load ho raha hai…";
    try {
      const snap = await getDocs(query(collection(db, "adOrders"), where("uid", "==", user.uid), limit(20)));
      const list = snap.docs.map((d) => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      box.innerHTML = list.length ? list.map((o) => {
        const [lbl, cls] = ORDER_STATUS[o.status] || [o.status, "pill-gray"];
        return `<div class="ord-row"><div><b>${escapeHtml(o.adTitle || "")}</b> × ${o.qty || 1}<div class="person-meta">${fmtDate(o.createdAt)}</div></div><span class="pill ${cls}">${lbl}</span></div>`;
      }).join("") : "Abhi tak koi order nahi.";
    } catch (e) { box.textContent = friendlyError(e); }
  };

  // ---- order bhejo ----
  q("#odForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    q("#odErr").classList.add("hidden");
    const name = q("#odName").value.trim(), phone = q("#odPhone").value.trim(), address = q("#odAddr").value.trim();
    const city = q("#odCity").value.trim(), pincode = q("#odPin").value.trim(), note = q("#odNote").value.trim();
    const qty = parseInt(q("#odQty").value, 10);
    if (!name) return err("Naam likhein.");
    if (!validateMobile(phone)) return err("Sahi 10 ank ka mobile number likhein.");
    if (address.length < 10) return err("Poora address likhein (kam se kam 10 akshar).");
    if (city.length < 2) return err("Sheher ka naam likhein.");
    if (!/^\d{6}$/.test(pincode)) return err("6 ank ka sahi pincode likhein.");
    if (!(qty >= 1 && qty <= 20)) return err("Quantity 1 se 20 ke beech rakhein.");
    if (findBadWord(address) || findBadWord(note) || findBadWord(name)) return err(BAD_MSG);
    if (Date.now() - lastOrderAt < 20000) return err("Thoda ruk kar dobara try karein.");

    const btn = q("#odGo"); btn.disabled = true; btn.textContent = "Order ja raha hai…";
    try {
      await addDoc(collection(db, "adOrders"), {
        adId: ad.id, adTitle: String(ad.title || "").slice(0, 80), uid: user.uid, name, phone, email: user.email || "",
        address, city, pincode, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null, qty, note,
        status: "new", createdAt: serverTimestamp()
      });
      lastOrderAt = Date.now();
      // agli baar ek click me order ho, isliye address yaad rakho (best-effort)
      updateDoc(doc(db, "users", user.uid), { address, city, pincode, ...(saved.phone ? {} : { phone }), updatedAt: serverTimestamp() }).catch(() => {});
      sheet.innerHTML = `<div style="text-align:center;padding:10px 0;"><div style="font-size:2.6rem;">✅</div>
        <div class="sheet-title" style="margin:8px 0;">Order ho gaya!</div>
        <p class="person-meta">Vikka Team aapse ${escapeHtml(phone)} par jald sampark karegi.</p>
        <button type="button" class="btn btn-primary" id="odDone" style="margin-top:14px;">Theek hai</button></div>`;
      q("#odDone").onclick = close;
    } catch (ex) {
      btn.disabled = false; btn.textContent = "✅ Order confirm karo";
      err(ex && ex.code === "permission-denied" ? "Ye order abhi nahi ho sakta (ad band ho gaya ya account blocked hai)." : friendlyError(ex));
    }
  });
}
