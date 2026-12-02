// team.js — Vikka Team dashboard. Not linked from the home page; open /vikka/ directly and log in.
// Access is decided by Firestore rules (appConfig/team.adminUids), not by this file:
// a non-team account gets permission-denied on every query below.
import { auth, db } from "../js/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { loginUser, logoutUser } from "../js/auth.js";
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, query, where, orderBy, limit, startAfter,
  getCountFromServer, serverTimestamp, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml, formatDate, showToast, friendlyError, withLoading } from "../js/common.js";
import { findBadWord, BAD_MSG } from "../js/badwords.js";
import { aheadStatus, reminderText } from "../js/affairs.js";
import { ORDER_STATUS } from "../js/ad-orders.js";
import { TYPE_LABEL, getFeatures, setFeature, setLandlordEnabled, issuePropertyCode, listLinksForProperty } from "../js/property-data.js";

const $ = (id) => document.getElementById(id);
const PAGE = 30;
const ROLE_LABEL = { roomAdmin: "Room Admin", roommate: "Student Corner", landlord: "Makan Malik" };
let booted = false;

function showView(v) {
  $("loader").classList.add("hidden");
  ["login", "denied", "app"].forEach((x) => $("view-" + x).classList.toggle("hidden", x !== v));
}

onAuthStateChanged(auth, async (user) => {
  if (!user) { showView("login"); return; }
  let isTeam = false;
  try {
    const snap = await getDoc(doc(db, "appConfig", "team"));
    isTeam = snap.exists() && (snap.data().adminUids || []).includes(user.uid);
  } catch (e) { isTeam = false; } // permission-denied => not on the team
  if (!isTeam) { $("deniedUid").textContent = "Aapka UID: " + user.uid; showView("denied"); return; }
  showView("app");
  if (!booted) { booted = true; boot(user); }
});

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("loginError"); err.classList.add("hidden");
  await withLoading($("loginBtn"), async () => {
    try { await loginUser($("loginEmail").value.trim(), $("loginPassword").value); }
    catch (ex) { err.textContent = friendlyError(ex); err.classList.remove("hidden"); }
  })();
});
const doLogout = async () => { booted = false; await logoutUser(); location.reload(); };
$("logoutBtn").addEventListener("click", doLogout);
$("deniedLogout").addEventListener("click", doLogout);

function boot(user) {
  $("greetText").textContent = "Hello, " + (user.displayName || "Team") + " 👋";
  document.querySelectorAll(".nav-item").forEach((item) => item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((i) => i.classList.remove("active"));
    item.classList.add("active");
    ["overview", "users", "rooms", "landlords", "ads", "orders", "gifts", "cable", "refer", "help", "notice"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== item.dataset.tab));
    if (item.dataset.tab === "landlords") { loadFeature(); loadProps(true); }
    if (item.dataset.tab === "ads") { loadAdsFlag(); loadAds(); }
    if (item.dataset.tab === "orders") { renderOrders(); $("ordersDot").classList.add("hidden"); }
    if (item.dataset.tab === "gifts") loadGifts();
    if (item.dataset.tab === "cable") loadCable();
    if (item.dataset.tab === "refer") loadRefer();
    if (item.dataset.tab === "help") loadHelp();
    if (item.dataset.tab === "notice") { loadNotice(); loadGroupName(); loadQrLink(); loadBranding(); }
  }));
  const requestedTab = new URLSearchParams(location.search).get("tab");
  if (requestedTab) {
    const target = document.querySelector(`.nav-item[data-tab="${CSS.escape(requestedTab)}"]`);
    if (target) target.click();
  }
  loadOverview(); loadUsers(true); loadRooms(true);
  watchOrders(); loadAffReminder(); setInterval(loadAffReminder, 30 * 60000);
}

// ================= OVERVIEW =================
async function count(q) { const s = await getCountFromServer(q); return s.data().count; }
async function loadOverview() {
  try {
    const U = collection(db, "users");
    const [total, admins, students, rooms, pendingGifts, mocks, props, linked, cables, openTickets] = await Promise.all([
      count(U),
      count(query(U, where("role", "==", "roomAdmin"))),
      count(query(U, where("role", "==", "roommate"))),
      count(collection(db, "rooms")),
      count(query(collection(db, "giftClaims"), where("status", "==", "pending"))),
      count(collection(db, "teamMocks")),
      count(collection(db, "properties")),
      count(query(collection(db, "propertyLinks"), where("status", "==", "active"))),
      count(collection(db, "cableClaims")).catch(() => 0),
      count(query(collection(db, "complaints"), where("status", "==", "open"))).catch(() => 0)
    ]);
    const card = (l, v) => `<div class="stat-card"><div class="label">${l}</div><div class="value">${v}</div></div>`;
    $("statGrid").innerHTML = card("👥 Total users", total) + card("👨‍💼 Room Admins", admins) + card("📚 Student Corner", students)
      + card("🏠 Rooms", rooms) + card("🎁 Pending gifts", pendingGifts) + card("🏆 Team mocks", mocks)
      + card("🏘️ PG / Hostel / Malik", props) + card("🔗 Connected rooms", linked)
      + card("🔌 Free cable claims", cables) + card("🆘 Khuli shikayat / help", openTickets);
  } catch (e) { $("statGrid").innerHTML = `<div class="card" style="grid-column:1/-1;">${escapeHtml(friendlyError(e))}</div>`; }
}

// ================= USERS =================
let users = [], usersLast = null, roleFilter = "", searchMode = false;
async function loadUsers(reset) {
  if (reset) { users = []; usersLast = null; searchMode = false; }
  try {
    const parts = [collection(db, "users"), orderBy("createdAt", "desc")];
    if (usersLast) parts.push(startAfter(usersLast));
    parts.push(limit(PAGE));
    const snap = await getDocs(query(...parts));
    users = users.concat(snap.docs.map((d) => d.data()));
    usersLast = snap.docs.length ? snap.docs[snap.docs.length - 1] : usersLast;
    $("usersMore").classList.toggle("hidden", snap.docs.length < PAGE);
  } catch (e) { showToast(friendlyError(e)); }
  renderUsers();
}
function renderUsers() {
  const q = $("userSearch").value.trim().toLowerCase();
  let list = users.filter((u) => !roleFilter || u.role === roleFilter);
  if (q && !searchMode) list = list.filter((u) => `${u.name} ${u.phone} ${u.email}`.toLowerCase().includes(q));
  $("usersList").innerHTML = list.length ? list.map((u) => `
    <div class="person-row">
      <div style="min-width:0;"><div class="person-name">${escapeHtml(u.name || "—")}</div>
      <div class="person-meta">${escapeHtml(u.phone || "")} · ${escapeHtml(u.email || "")}</div>
      <div class="person-meta">Joined ${u.createdAt ? formatDate(u.createdAt) : "—"}${u.roomId ? " · Room se juda" : " · Bina room"}</div></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
        <span class="pill ${u.role === "roomAdmin" ? "pill-orange" : "pill-gray"}">${escapeHtml(ROLE_LABEL[u.role] || u.role || "—")}</span>
        ${u.blocked ? `<span class="pill pill-red">Blocked</span>` : ""}
        <button class="btn-text" style="font-size:.75rem;padding:2px;${u.blocked ? "" : "color:var(--red);"}" data-block="${escapeHtml(u.uid)}" data-on="${u.blocked ? 1 : 0}">${u.blocked ? "Unblock" : "Block"}</button>
        <button class="btn-text" style="font-size:.75rem;padding:2px;" data-uid="${escapeHtml(u.uid)}">UID copy</button>
      </div>
    </div>`).join("") : `<div class="empty-state"><div class="emoji">👥</div>Koi user nahi mila.</div>`;
  $("usersList").querySelectorAll("[data-block]").forEach((b) => b.onclick = async () => {
    const unblock = b.dataset.on === "1", u = users.find((x) => x.uid === b.dataset.block);
    if (!confirm(unblock ? `${u?.name || "User"} ko unblock karein?` : `${u?.name || "User"} ko block karein? App aur chat dono band ho jayenge.`)) return;
    try { await updateDoc(doc(db, "users", b.dataset.block), { blocked: !unblock, updatedAt: serverTimestamp() }); if (u) u.blocked = !unblock; renderUsers(); showToast(unblock ? "Unblock ho gaya." : "Block ho gaya."); }
    catch (e) { showToast(friendlyError(e)); }
  });
  $("usersList").querySelectorAll("[data-uid]").forEach((b) => b.onclick = () => navigator.clipboard.writeText(b.dataset.uid).then(() => showToast("UID copy ho gaya.")));
}
$("usersMore").addEventListener("click", () => loadUsers(false));
$("userSearch").addEventListener("input", () => { if (!searchMode) renderUsers(); });
document.querySelectorAll("#roleFilter .chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll("#roleFilter .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); roleFilter = chip.dataset.role; renderUsers();
}));
// Exact lookup by phone / email (finds people who aren't in the loaded pages yet)
$("userFind").addEventListener("click", async () => {
  const v = $("userSearch").value.trim();
  if (!v) { loadUsers(true); return; }
  const field = v.includes("@") ? "email" : /^\d{10}$/.test(v) ? "phone" : null;
  if (!field) { showToast("Phone (10 digit) ya poora email likho. Naam se sirf loaded list filter hoti hai."); renderUsers(); return; }
  try {
    const snap = await getDocs(query(collection(db, "users"), where(field, "==", v), limit(10)));
    users = snap.docs.map((d) => d.data()); searchMode = true; $("usersMore").classList.add("hidden");
    renderUsers();
    if (!users.length) showToast("Koi user nahi mila.");
  } catch (e) { showToast(friendlyError(e)); }
});

// ================= ROOMS =================
let rooms = [], roomsLast = null;
async function loadRooms(reset) {
  if (reset) { rooms = []; roomsLast = null; }
  try {
    const parts = [collection(db, "rooms"), orderBy("createdAt", "desc")];
    if (roomsLast) parts.push(startAfter(roomsLast));
    parts.push(limit(PAGE));
    const snap = await getDocs(query(...parts));
    rooms = rooms.concat(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    roomsLast = snap.docs.length ? snap.docs[snap.docs.length - 1] : roomsLast;
    $("roomsMore").classList.toggle("hidden", snap.docs.length < PAGE);
  } catch (e) { showToast(friendlyError(e)); }
  renderRooms();
}
function renderRooms() {
  $("roomsList").innerHTML = rooms.length ? rooms.map((r) => `
    <div class="person-row" style="flex-wrap:wrap;">
      <div style="min-width:0;"><div class="person-name">${escapeHtml(r.name || "—")} <span class="person-meta">(${escapeHtml(r.flatNumber || "")})</span></div>
      <div class="person-meta">${escapeHtml(r.city || "")} · Code ${escapeHtml(r.code || "")} · ${r.createdAt ? formatDate(r.createdAt) : ""}</div></div>
      <button class="btn-text" data-room="${r.id}">Members dekho</button>
      <div class="sub-list hidden" id="sub-${r.id}" style="width:100%;"></div>
    </div>`).join("") : `<div class="empty-state"><div class="emoji">🏠</div>Abhi koi room nahi.</div>`;
  $("roomsList").querySelectorAll("[data-room]").forEach((b) => b.onclick = () => showMembers(b.dataset.room));
}
async function showMembers(roomId) {
  const box = $("sub-" + roomId);
  if (!box.classList.contains("hidden")) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden"); box.textContent = "Loading…";
  try {
    const snap = await getDocs(collection(db, "rooms", roomId, "members"));
    const rows = await Promise.all(snap.docs.map(async (d) => {
      const m = d.data(); let name = "Unknown", phone = "";
      try { const u = await getDoc(doc(db, "users", m.uid)); if (u.exists()) { name = u.data().name; phone = u.data().phone || ""; } } catch (e) { /* keep placeholder */ }
      return `<div>${m.role === "admin" ? "👨‍💼" : "👤"} <b>${escapeHtml(name)}</b> ${escapeHtml(phone)} · ${m.status === "active" ? "Active" : "Hataya gaya"}</div>`;
    }));
    box.innerHTML = rows.join("") || "Koi member nahi.";
  } catch (e) { box.textContent = friendlyError(e); }
}
$("roomsMore").addEventListener("click", () => loadRooms(false));

// ================= GIFTS =================
let giftStatus = "pending";
document.querySelectorAll("#giftFilter .chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll("#giftFilter .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); giftStatus = chip.dataset.st; loadGifts();
}));
async function loadGifts() {
  try {
    const parts = [collection(db, "giftClaims")];
    if (giftStatus) parts.push(where("status", "==", giftStatus));
    parts.push(limit(100));
    const snap = await getDocs(query(...parts));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    $("giftsList").innerHTML = list.length ? list.map((c) => `
      <div class="person-row">
        <div style="min-width:0;"><div class="person-name">${escapeHtml(c.name || "—")} · Hafta ${escapeHtml(c.week || "")}</div>
        <div class="person-meta">${escapeHtml(c.email || "")} · ${c.done}/${c.total} tasks${c.giftNote ? " · " + escapeHtml(c.giftNote) : ""}</div></div>
        ${c.status === "sent" ? `<span class="pill pill-green">Bheja ✅</span>` : `<button class="btn btn-outline" style="width:auto;padding:8px 12px;" data-claim="${c.id}">Sent mark karo</button>`}
      </div>`).join("") : `<div class="empty-state"><div class="emoji">🎁</div>Koi claim nahi.</div>`;
    $("giftsList").querySelectorAll("[data-claim]").forEach((b) => b.onclick = async () => {
      const note = prompt("Student ko dikhne wala note (optional), e.g. 'Notebook bheja':", "");
      if (note === null) return;
      try {
        await updateDoc(doc(db, "giftClaims", b.dataset.claim), { status: "sent", giftNote: note.trim().slice(0, 120), sentAt: serverTimestamp() });
        showToast("Mark ho gaya."); loadGifts(); loadOverview();
      } catch (e) { showToast(friendlyError(e)); }
    });
  } catch (e) { $("giftsList").innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
}

// ================= CABLE (free C-to-C cable) =================
async function loadCable() {
  loadCableOffer();
  try {
    const snap = await getDocs(query(collection(db, "cableClaims"), orderBy("number"), limit(300)));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    await Promise.all(list.map(async (c) => {
      try { const p = await getDoc(doc(db, "userPoints", c.id)); c.days = p.exists() ? Number(p.data().totalLogins) || 0 : 0; } catch (e) { c.days = 0; }
    }));
    const sent = list.filter((c) => c.status === "sent").length, noAddr = list.filter((c) => !c.address).length;
    $("cableSummary").innerHTML = `Claim hui: <b>${list.length}</b> · Bheji gayi: <b>${sent}</b> · Address baaki: <b>${noAddr}</b>`;
    $("cableList").innerHTML = list.length ? list.map((c) => `
      <div class="person-row" style="flex-wrap:wrap;">
        <div style="min-width:0;flex:1;"><div class="person-name">#${c.number} · ${escapeHtml(c.name || "—")}</div>
          <div class="person-meta">${escapeHtml(c.phone || "")} · ${escapeHtml(c.email || "")} · ${c.days >= 7 ? "✅" : "⏳"} ${c.days}/7 din app use</div>
          <div class="person-meta">${c.address ? `📍 ${escapeHtml(c.address)}, ${escapeHtml(c.city || "")} - ${escapeHtml(c.pincode || "")}` : "⏳ Address abhi nahi bhara"}${c.note ? " · " + escapeHtml(c.note) : ""}</div></div>
        ${c.status === "sent" ? `<span class="pill pill-green">Bheji ✅</span>` : `<button class="btn btn-outline" style="width:auto;padding:8px 12px;" data-cable="${c.id}" ${c.address ? "" : "disabled"}>Bheji mark karo</button>`}
      </div>`).join("") : `<div class="empty-state"><div class="emoji">🔌</div>Abhi kisi student ne claim nahi kiya.</div>`;
    $("cableList").querySelectorAll("[data-cable]").forEach((b) => b.onclick = async () => {
      const note = prompt("Student ko dikhne wala note (optional), e.g. 'Speed Post tracking: XXXX':", "");
      if (note === null) return;
      try { await updateDoc(doc(db, "cableClaims", b.dataset.cable), { status: "sent", note: note.trim().slice(0, 120), sentAt: serverTimestamp() }); showToast("Mark ho gaya."); loadCable(); }
      catch (e) { showToast(friendlyError(e)); }
    });
  } catch (e) { $("cableList").innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
}

// ================= REFER (5 dost = 1 cable) =================
async function loadRefer() {
  try {
    const [rs, ws] = await Promise.all([
      getDocs(query(collection(db, "referrals"), orderBy("createdAt", "desc"), limit(500))),
      getDocs(query(collection(db, "referralRewards"), orderBy("createdAt", "desc"), limit(200)))
    ]);
    const refs = rs.docs.map((d) => ({ id: d.id, ...d.data() }));
    const rewards = ws.docs.map((d) => ({ id: d.id, ...d.data() }));
    const byCode = {};
    refs.forEach((r) => { (byCode[r.code] = byCode[r.code] || []).push(r); });
    const doneOf = (code) => (byCode[code] || []).filter((r) => (r.days || 0) >= 7).length;
    const qualified = Object.keys(byCode).filter((c) => doneOf(c) >= 5).length;
    $("referSummary").innerHTML = `Referral hue dost: <b>${refs.length}</b> · Referrer: <b>${Object.keys(byCode).length}</b> · 5 dost pure kar chuke: <b>${qualified}</b> · Address aaye: <b>${rewards.length}</b>`;
    $("referRewards").innerHTML = rewards.length ? rewards.map((w) => {
      const n = doneOf(w.id.slice(0, 8));
      return `<div class="person-row" style="flex-wrap:wrap;">
        <div style="min-width:0;flex:1;"><div class="person-name">${escapeHtml(w.name || "—")} · ${n >= 5 ? "✅" : "⚠️"} ${n}/5 dost pure</div>
          <div class="person-meta">${escapeHtml(w.phone || "")} · ${escapeHtml(w.email || "")}</div>
          <div class="person-meta">📍 ${escapeHtml(w.address || "")}, ${escapeHtml(w.city || "")} - ${escapeHtml(w.pincode || "")}${w.note ? " · " + escapeHtml(w.note) : ""}</div></div>
        ${w.status === "sent" ? `<span class="pill pill-green">Bheji ✅</span>` : `<button class="btn btn-outline" style="width:auto;padding:8px 12px;" data-reward="${w.id}" ${n >= 5 ? "" : "disabled"}>Bheji mark karo</button>`}
      </div>`;
    }).join("") : `<div class="empty-state"><div class="emoji">📦</div>Abhi kisi ne address nahi bheja.</div>`;
    $("referRewards").querySelectorAll("[data-reward]").forEach((b) => b.onclick = async () => {
      const note = prompt("Student ko dikhne wala note (optional), e.g. 'Speed Post tracking: XXXX':", "");
      if (note === null) return;
      try { await updateDoc(doc(db, "referralRewards", b.dataset.reward), { status: "sent", note: note.trim().slice(0, 120), sentAt: serverTimestamp() }); showToast("Mark ho gaya."); loadRefer(); }
      catch (e) { showToast(friendlyError(e)); }
    });
    $("referList").innerHTML = Object.keys(byCode).length ? Object.keys(byCode).map((code) => `
      <div class="person-row" style="flex-wrap:wrap;">
        <div style="min-width:0;flex:1;"><div class="person-name">Referrer code: ${escapeHtml(code)} · ${doneOf(code)}/5 pure</div>
          <div class="person-meta">${byCode[code].map((r) => `${escapeHtml(r.name || "—")} (${Math.min(r.days || 0, 7)}/7)`).join(" · ")}</div></div>
      </div>`).join("") : `<div class="empty-state"><div class="emoji">🤝</div>Abhi koi referral nahi.</div>`;
  } catch (e) { $("referList").innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
}

// cable offer ON/OFF + limit (appConfig/cable)
let cableOn = true;
async function loadCableOffer() {
  try {
    const s = await getDoc(doc(db, "appConfig", "cable"));
    cableOn = !s.exists() || s.data().enabled !== false;
    const limit = s.exists() ? Number(s.data().limit) || 0 : 50;   // doc na ho to default pehle 50
    $("cableLimit").value = limit;
    $("cableState").textContent = (cableOn ? "🟢 Offer ON" : "🔴 Offer OFF") + (limit ? ` — pehle ${limit} ko` : " — sabke liye");
    $("cableToggle").textContent = cableOn ? "OFF karo" : "ON karo";
    $("cableToggle").className = "btn " + (cableOn ? "btn-outline" : "btn-primary");
  } catch (e) { $("cableState").textContent = friendlyError(e); }
}
async function saveCableOffer(enabled, limit) {
  try { await setDoc(doc(db, "appConfig", "cable"), { enabled, limit, updatedAt: serverTimestamp() }); showToast("Offer save ho gaya."); }
  catch (e) { showToast(friendlyError(e)); }
  await loadCableOffer();
}
$("cableToggle").addEventListener("click", withLoading($("cableToggle"), () => saveCableOffer(!cableOn, Math.max(0, parseInt($("cableLimit").value, 10) || 0))));
$("cableLimitSave").addEventListener("click", withLoading($("cableLimitSave"), () => saveCableOffer(cableOn, Math.max(0, parseInt($("cableLimit").value, 10) || 0))));

// chat group ka naam (appConfig/chat)
async function loadGroupName() {
  try { const s = await getDoc(doc(db, "appConfig", "chat")); $("groupNameInput").value = s.exists() ? (s.data().groupName || "") : ""; } catch (e) { /* ignore */ }
}
$("groupNameSave").addEventListener("click", withLoading($("groupNameSave"), async () => {
  const name = $("groupNameInput").value.trim().slice(0, 40);
  if (findBadWord(name)) return showToast(BAD_MSG);
  try { await setDoc(doc(db, "appConfig", "chat"), { groupName: name, updatedAt: serverTimestamp() }); showToast("Group ka naam badal gaya."); }
  catch (e) { showToast(friendlyError(e)); }
}));

// poster QR ka link (appConfig/qr)
async function loadQrLink() {
  try { const s = await getDoc(doc(db, "appConfig", "qr")); $("qrLinkInput").value = s.exists() ? (s.data().url || "") : ""; } catch (e) { /* ignore */ }
}
$("qrLinkSave").addEventListener("click", withLoading($("qrLinkSave"), async () => {
  const url = $("qrLinkInput").value.trim().slice(0, 300);
  if (!/^https:\/\/\S+$/i.test(url)) return showToast("Link https:// se shuru hona chahiye.");
  try { await setDoc(doc(db, "appConfig", "qr"), { url, updatedAt: serverTimestamp() }); showToast("QR ka link badal gaya."); }
  catch (e) { showToast(friendlyError(e)); }
}));

// device lock hatao (deviceLocks)
$("devUnlock").addEventListener("click", withLoading($("devUnlock"), async () => {
  const uid = $("devUid").value.trim();
  if (!uid) return showToast("Student ka UID likho.");
  try {
    const snap = await getDocs(query(collection(db, "deviceLocks"), where("uid", "==", uid)));
    if (snap.empty) return showToast("Is UID ka koi device lock nahi mila.");
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    showToast(snap.size + " device lock hat gaya."); $("devUid").value = "";
  } catch (e) { showToast(friendlyError(e)); }
}));

// ================= HELP / SHIKAYAT =================
let helpStatus = "open";
document.querySelectorAll("#helpFilter .chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll("#helpFilter .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); helpStatus = chip.dataset.st; loadHelp();
}));
async function loadHelp() {
  try {
    const snap = await getDocs(query(collection(db, "complaints"), where("status", "==", helpStatus), limit(100)));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    $("helpList").innerHTML = list.length ? list.map((t) => `
      <div class="person-row" style="flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <div class="person-name">${t.type === "complaint" ? "📝" : "❓"} ${escapeHtml(t.category || "")} <span class="pill pill-gray">${escapeHtml(ROLE_LABEL[t.role] || t.role || "")}</span></div>
          <div class="person-meta">${escapeHtml(t.name || "—")} · ${escapeHtml(t.phone || "")} · ${escapeHtml(t.email || "")} · ${t.createdAt ? formatDate(t.createdAt) : ""}</div>
          <div style="margin:6px 0;white-space:pre-wrap;">${escapeHtml(t.message || "")}</div>
          ${t.reply ? `<div class="person-meta">↩️ Aapka jawab: ${escapeHtml(t.reply)}</div>` : ""}
        </div>
        ${t.status === "open" ? `<button class="btn btn-primary" style="width:auto;padding:8px 12px;" data-reply="${t.id}">Jawab + Hal</button>` : `<button class="btn-text" data-reopen="${t.id}">Dobara kholo</button>`}
      </div>`).join("") : `<div class="empty-state"><div class="emoji">🆘</div>${helpStatus === "open" ? "Koi khuli shikayat nahi 🎉" : "Abhi tak koi hal nahi hui."}</div>`;
    $("helpList").querySelectorAll("[data-reply]").forEach((b) => b.onclick = async () => {
      const reply = prompt("Student ko jawab likho (max 300 akshar):", "");
      if (reply === null) return;
      try { await updateDoc(doc(db, "complaints", b.dataset.reply), { status: "resolved", reply: reply.trim().slice(0, 300), repliedAt: serverTimestamp() }); showToast("Jawab bhej diya."); loadHelp(); loadOverview(); }
      catch (e) { showToast(friendlyError(e)); }
    });
    $("helpList").querySelectorAll("[data-reopen]").forEach((b) => b.onclick = async () => {
      try { await updateDoc(doc(db, "complaints", b.dataset.reopen), { status: "open" }); loadHelp(); loadOverview(); }
      catch (e) { showToast(friendlyError(e)); }
    });
  } catch (e) { $("helpList").innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
}


// ================= VIKKA STUDIES BRANDING =================
let pendingBrandLogo = "";
async function loadBranding() {
  try {
    const snap = await getDoc(doc(db, "appConfig", "branding"));
    const logo = snap.exists() ? (snap.data().logoData || "") : "";
    $("brandLogoPreview").src = logo || "../icon-192.png";
  } catch (e) { showToast(friendlyError(e)); }
}
$("brandLogoFile").addEventListener("change", async () => {
  const file = $("brandLogoFile").files?.[0];
  if (!file) { pendingBrandLogo = ""; return; }
  if (file.size > 5 * 1024 * 1024) { showToast("Logo file 5 MB se chhoti rakhein."); $("brandLogoFile").value = ""; return; }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { showToast("PNG, JPG ya WEBP image select karein."); $("brandLogoFile").value = ""; return; }
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const image = await new Promise((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = dataUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const scale = Math.min(512 / image.width, 512 / image.height);
    const w = image.width * scale, h = image.height * scale;
    ctx.clearRect(0, 0, 512, 512);
    ctx.drawImage(image, (512 - w) / 2, (512 - h) / 2, w, h);
    pendingBrandLogo = canvas.toDataURL("image/jpeg", 0.78);
    $("brandLogoPreview").src = pendingBrandLogo;
  } catch (e) { showToast("Image read nahi ho payi."); }
});
$("brandLogoSave").addEventListener("click", withLoading($("brandLogoSave"), async () => {
  if (!pendingBrandLogo) return showToast("Pehle naya logo select karein.");
  if (pendingBrandLogo.length > 850000) return showToast("Logo bahut bada hai. Chhoti/saaf image select karein.");
  try {
    await setDoc(doc(db, "appConfig", "branding"), { logoData: pendingBrandLogo, updatedAt: serverTimestamp() });
    showToast("Logo save ho gaya. App refresh karne par update dikhega.");
    pendingBrandLogo = ""; $("brandLogoFile").value = "";
  } catch (e) { showToast(friendlyError(e)); }
}));
$("brandLogoReset").addEventListener("click", withLoading($("brandLogoReset"), async () => {
  try {
    await setDoc(doc(db, "appConfig", "branding"), { logoData: "", updatedAt: serverTimestamp() });
    $("brandLogoPreview").src = "../icon-192.png";
    pendingBrandLogo = ""; $("brandLogoFile").value = "";
    showToast("Default Vikka logo restore ho gaya.");
  } catch (e) { showToast(friendlyError(e)); }
}));

// ================= NOTICE =================
async function loadNotice() {
  try { const s = await getDoc(doc(db, "appConfig", "gifts")); $("noticeText").value = s.exists() ? (s.data().message || "") : ""; } catch (e) { /* ignore */ }
}
$("noticeSave").addEventListener("click", withLoading($("noticeSave"), async () => {
  try {
    await setDoc(doc(db, "appConfig", "gifts"), { message: $("noticeText").value.trim().slice(0, 300) });
    showToast("Message save ho gaya.");
  } catch (e) { showToast(friendlyError(e)); }
}));

// ================= PG / HOSTEL / MAKAN MALIK =================
let featOn = false;
async function loadFeature() {
  featOn = (await getFeatures()).landlordEnabled;
  $("featState").textContent = featOn ? "🟢 ON — sab ke liye chalu" : "🔴 OFF — abhi band";
  $("featToggle").textContent = featOn ? "OFF karo" : "ON karo";
  $("featToggle").className = "btn " + (featOn ? "btn-outline" : "btn-primary");
}
$("featToggle").addEventListener("click", withLoading($("featToggle"), async () => {
  const next = !featOn;
  if (!confirm(next ? "PG / Hostel / Makan Malik feature ON karein?" : "Feature OFF karein? Naye register / connect band ho jayenge.")) return;
  try { await setLandlordEnabled(next); showToast(next ? "Feature ON ho gaya." : "Feature OFF ho gaya."); }
  catch (e) { showToast(friendlyError(e)); }
  await loadFeature();
}));

let props = [], propsLast = null, propStatus = "";
document.querySelectorAll("#propFilter .chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll("#propFilter .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); propStatus = chip.dataset.st; loadProps(true);
}));
async function loadProps(reset) {
  if (reset) { props = []; propsLast = null; }
  try {
    const parts = [collection(db, "properties")];
    if (propStatus) parts.push(where("status", "==", propStatus));
    else parts.push(orderBy("createdAt", "desc"));
    if (propsLast) parts.push(startAfter(propsLast));
    parts.push(limit(PAGE));
    const snap = await getDocs(query(...parts));
    props = props.concat(await Promise.all(snap.docs.map(async (d) => {
      const p = { id: d.id, ...d.data() }; p.owner = {};
      try { const u = await getDoc(doc(db, "users", p.ownerUid)); if (u.exists()) p.owner = u.data(); } catch (e) { /* keep empty */ }
      return p;
    })));
    propsLast = snap.docs.length ? snap.docs[snap.docs.length - 1] : propsLast;
    $("propsMore").classList.toggle("hidden", snap.docs.length < PAGE);
  } catch (e) { showToast(friendlyError(e)); }
  renderProps();
}
function renderProps() {
  $("propsList").innerHTML = props.length ? props.map((p) => `
    <div class="person-row" style="flex-wrap:wrap;">
      <div style="min-width:0;"><div class="person-name">${escapeHtml(p.name || "—")} <span class="pill pill-gray">${escapeHtml(TYPE_LABEL[p.propertyType] || "")}</span></div>
      <div class="person-meta">${escapeHtml(p.owner.name || "")} · ${escapeHtml(p.phone || p.owner.phone || "")} · ${escapeHtml(p.city || "")}</div>
      <div class="person-meta">${escapeHtml(p.address || "")}${p.totalRooms ? " · " + p.totalRooms + " rooms/beds" : ""}</div></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
        ${p.code ? `<b>${escapeHtml(p.code)}</b><button class="btn-text" style="font-size:.75rem;padding:2px;" data-copy="${escapeHtml(p.code)}">Code copy</button><button class="btn-text" style="font-size:.75rem;padding:2px;" data-links="${p.id}">Connected rooms</button>`
          : `<button class="btn btn-primary" style="width:auto;padding:8px 12px;" data-issue="${p.id}">Code banao</button>`}
      </div>
      <div class="sub-list hidden" id="plinks-${p.id}" style="width:100%;"></div>
    </div>`).join("") : `<div class="empty-state"><div class="emoji">🏘️</div>Abhi koi PG / Hostel / Makan Malik registered nahi.</div>`;
  const box = $("propsList");
  box.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => showToast("Code copy ho gaya.")));
  box.querySelectorAll("[data-issue]").forEach((b) => b.onclick = async () => {
    const p = props.find((x) => x.id === b.dataset.issue);
    b.disabled = true;
    try { const code = await issuePropertyCode(p); showToast("Code ban gaya: " + code); loadProps(true); loadOverview(); }
    catch (e) { showToast(friendlyError(e)); b.disabled = false; }
  });
  box.querySelectorAll("[data-links]").forEach((b) => b.onclick = async () => {
    const sub = $("plinks-" + b.dataset.links);
    if (!sub.classList.contains("hidden")) { sub.classList.add("hidden"); return; }
    sub.classList.remove("hidden"); sub.textContent = "Loading…";
    try {
      const list = await listLinksForProperty(b.dataset.links);
      sub.innerHTML = list.map((l) => `<div>🏠 <b>${escapeHtml(l.roomName || "Room")}</b> ${escapeHtml(l.flatNumber || "")} · ${escapeHtml(l.adminName || "")} ${escapeHtml(l.adminPhone || "")}</div>`).join("") || "Abhi koi room connect nahi hua.";
    } catch (e) { sub.textContent = friendlyError(e); }
  });
}
$("propsMore").addEventListener("click", () => loadProps(false));

// ================= ADS =================
let adsOn = false, adImageData = "";
async function loadAdsFlag() {
  adsOn = (await getFeatures()).adsEnabled;
  $("adsState").textContent = adsOn ? "🟢 ON — ads dikh rahe hain" : "🔴 OFF — koi ad nahi";
  $("adsToggle").textContent = adsOn ? "OFF karo" : "ON karo";
  $("adsToggle").className = "btn " + (adsOn ? "btn-outline" : "btn-primary");
}
$("adsToggle").addEventListener("click", withLoading($("adsToggle"), async () => {
  const next = !adsOn;
  if (!confirm(next ? "Ads ON karein?" : "Ads OFF karein? App pehle jaisa ho jayega.")) return;
  try { await setFeature("adsEnabled", next); showToast(next ? "Ads ON." : "Ads OFF."); }
  catch (e) { showToast(friendlyError(e)); }
  await loadAdsFlag();
}));
document.querySelectorAll("#adPlaces .chip, #adOrderChip .chip").forEach((c) => c.addEventListener("click", () => c.classList.toggle("active")));
const okUrl = (u, httpOk) => !u || (httpOk ? /^https?:\/\//i : /^https:\/\//i).test(u);
const adImg = (a) => (typeof a.imageData === "string" && a.imageData.startsWith("data:image/")) ? a.imageData : (a.imageUrl || "");

// File se image: canvas par chhoti karke JPEG (data-URL) banate hain, taaki Storage ki zaroorat na ho aur ad turant khule.
function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Ye photo khul nahi payi. Dusri photo chunein.")); };
    img.src = url;
  });
}
async function compressImage(file) {
  const img = await loadImage(file);
  const MAX_CHARS = 200000;   // firestore.rules me limit 230000 hai
  for (let w = Math.min(960, img.width); w >= 320; w = Math.round(w * 0.8)) {
    const h = Math.max(1, Math.round(img.height * w / img.width));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const out = c.toDataURL("image/jpeg", q);
      if (out.length <= MAX_CHARS) return out;
    }
  }
  throw new Error("Photo bahut badi hai, chhoti photo chunein.");
}
$("adFile").addEventListener("change", async () => {
  const f = $("adFile").files[0];
  adImageData = ""; $("adFilePrev").classList.add("hidden");
  if (!f) return;
  if (!/^image\/(png|jpe?g|webp)$/i.test(f.type)) { $("adFile").value = ""; return showToast("Sirf PNG / JPG / WEBP photo chunein."); }
  if (f.size > 12 * 1024 * 1024) { $("adFile").value = ""; return showToast("Photo 12 MB se chhoti honi chahiye."); }
  $("adFileInfo").textContent = "Photo chhoti ho rahi hai…";
  try {
    adImageData = await compressImage(f);
    $("adFilePrev").src = adImageData; $("adFilePrev").classList.remove("hidden");
    $("adFileInfo").textContent = `✅ Photo taiyar (${Math.round(adImageData.length * 0.75 / 1024)} KB)`;
  } catch (e) { $("adFile").value = ""; $("adFileInfo").textContent = ""; showToast(e.message || "Photo nahi ban payi."); }
});

$("adSave").addEventListener("click", withLoading($("adSave"), async () => {
  const title = $("adTitle").value.trim(), text = $("adText").value.trim(), price = $("adPrice").value.trim();
  const imageUrl = $("adImage").value.trim(), linkUrl = $("adLink").value.trim();
  const orderEnabled = $("adOrderChip").querySelector(".chip").classList.contains("active");
  const placements = [...document.querySelectorAll("#adPlaces .chip.active")].map((c) => c.dataset.p);
  if (!title) return showToast("Title zaroori hai.");
  if (!adImageData && !imageUrl && !text) return showToast("Photo, image link ya chhota text me se kuch to do.");
  if (!okUrl(imageUrl, false)) return showToast("Image link https:// se shuru hona chahiye.");
  if (!okUrl(linkUrl, true)) return showToast("Link http:// ya https:// se shuru hona chahiye.");
  if (!placements.length) return showToast("Kam se kam ek jagah chuno.");
  try {
    await addDoc(collection(db, "ads"), { title, text, price, imageUrl, imageData: adImageData, linkUrl, placements, orderEnabled, active: true, clicks: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    ["adTitle", "adText", "adPrice", "adImage", "adLink", "adFile"].forEach((id) => { $(id).value = ""; });
    adImageData = ""; $("adFilePrev").classList.add("hidden"); $("adFileInfo").textContent = "Photo apne aap chhoti (compress) ho jati hai.";
    showToast("Ad ban gaya."); loadAds();
  } catch (e) { showToast(friendlyError(e)); }
}));
const PLACE_LABEL = { home: "Home", room: "Room", study: "Studies", landlord: "PG/Malik" };
async function loadAds() {
  try {
    const snap = await getDocs(query(collection(db, "ads"), orderBy("createdAt", "desc"), limit(100)));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    $("adsList").innerHTML = list.length ? list.map((a) => `
      <div class="person-row" style="flex-wrap:wrap;">
        <div style="min-width:0;flex:1;"><div class="person-name">${escapeHtml(a.title)} ${a.active ? `<span class="pill pill-green">Chalu</span>` : `<span class="pill pill-gray">Ruka</span>`} ${a.orderEnabled ? `<span class="pill pill-orange">🛒 Order ON</span>` : ""}</div>
          ${adImg(a) ? `<img class="ad-prev" src="${escapeHtml(adImg(a))}" alt="" referrerpolicy="no-referrer">` : ""}
          <div class="person-meta">${escapeHtml(a.text || "")}${a.price ? ` · ${escapeHtml(a.price)}` : ""}</div>
          <div class="person-meta">📍 ${(a.placements || []).map((p) => PLACE_LABEL[p] || p).join(", ")} · 👆 ${a.clicks || 0} clicks${a.linkUrl ? "" : " · website link nahi"}</div></div>
        <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;">
          <button class="btn-text" data-adtoggle="${a.id}" data-on="${a.active ? 1 : 0}">${a.active ? "Ruko (pause)" : "Dobara chalu"}</button>
          <button class="btn-text" data-adorder="${a.id}" data-on="${a.orderEnabled ? 1 : 0}">${a.orderEnabled ? "Order button band" : "Order button chalu"}</button>
          <button class="btn-text" style="color:var(--red);" data-addel="${a.id}">Delete</button>
        </div>
      </div>`).join("") : `<div class="empty-state"><div class="emoji">📢</div>Abhi koi ad nahi. Upar se naya banao.</div>`;
    $("adsList").querySelectorAll("[data-adtoggle]").forEach((b) => b.onclick = async () => {
      try { await updateDoc(doc(db, "ads", b.dataset.adtoggle), { active: b.dataset.on !== "1", updatedAt: serverTimestamp() }); loadAds(); }
      catch (e) { showToast(friendlyError(e)); }
    });
    $("adsList").querySelectorAll("[data-adorder]").forEach((b) => b.onclick = async () => {
      try { await updateDoc(doc(db, "ads", b.dataset.adorder), { orderEnabled: b.dataset.on !== "1", updatedAt: serverTimestamp() }); loadAds(); }
      catch (e) { showToast(friendlyError(e)); }
    });
    $("adsList").querySelectorAll("[data-addel]").forEach((b) => b.onclick = async () => {
      if (!confirm("Ye ad hamesha ke liye delete karein?")) return;
      try { await deleteDoc(doc(db, "ads", b.dataset.addel)); loadAds(); } catch (e) { showToast(friendlyError(e)); }
    });
  } catch (e) { $("adsList").innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
}

// ================= AD ORDERS =================
let ordersAll = [], orderFilter = "new", ordersFirst = true;
const phoneTel = (p) => String(p || "").replace(/\D/g, "").slice(-10);
function mapUrl(o) {
  return (typeof o.lat === "number" && typeof o.lng === "number")
    ? `https://www.google.com/maps?q=${o.lat},${o.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([o.address, o.city, o.pincode].filter(Boolean).join(" "))}`;
}
function notify(title, body) {
  try { if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body, icon: "../icon-192.png" }); } catch (e) { /* ignore */ }
}
function watchOrders() {
  onSnapshot(query(collection(db, "adOrders"), orderBy("createdAt", "desc"), limit(300)), (snap) => {
    ordersAll = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const fresh = ordersAll.filter((o) => o.status === "new").length;
    $("ordersAlert").innerHTML = fresh
      ? `🆕 <b>${fresh}</b> naya order aapka intezaar kar raha hai. <button class="btn-text" id="ordersGo">Orders dekho →</button>`
      : "Abhi koi naya order nahi.";
    const go = $("ordersGo"); if (go) go.onclick = () => document.querySelector('.nav-item[data-tab="orders"]').click();
    const onTab = !$("tab-orders").classList.contains("hidden");
    $("ordersDot").classList.toggle("hidden", !fresh || onTab);
    if (!ordersFirst) {
      snap.docChanges().filter((c) => c.type === "added" && c.doc.data().status === "new").forEach((c) => {
        const o = c.doc.data(); showToast(`🛒 Naya order: ${o.name} — ${o.adTitle}`); notify("🛒 Naya order", `${o.name} · ${o.adTitle}`);
      });
    }
    ordersFirst = false;
    if (onTab) renderOrders();
  }, () => { $("ordersAlert").textContent = "Orders load nahi ho paye."; });
}
document.querySelectorAll("#orderFilter .chip").forEach((c) => c.addEventListener("click", () => {
  document.querySelectorAll("#orderFilter .chip").forEach((x) => x.classList.remove("active"));
  c.classList.add("active"); orderFilter = c.dataset.st; renderOrders();
}));
function renderOrders() {
  const list = ordersAll.filter((o) => !orderFilter || o.status === orderFilter);
  $("ordersList").innerHTML = list.length ? list.map((o) => {
    const [lbl, cls] = ORDER_STATUS[o.status] || [o.status, "pill-gray"], ph = phoneTel(o.phone);
    const when = o.createdAt && o.createdAt.toDate ? o.createdAt.toDate().toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const next = { new: [["confirmed", "✅ Confirm karo"], ["cancelled", "❌ Cancel"]], confirmed: [["delivered", "📦 Delivered"], ["cancelled", "❌ Cancel"]], delivered: [], cancelled: [["new", "↩️ Dobara naya"]] }[o.status] || [];
    return `<div class="person-row" style="flex-direction:column;align-items:stretch;gap:6px;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
        <div class="person-name">🛒 ${escapeHtml(o.adTitle || "")} × ${o.qty || 1}</div><span class="pill ${cls}">${lbl}</span></div>
      <div>👤 <b>${escapeHtml(o.name || "")}</b> · 📞 <a href="tel:${ph}">${escapeHtml(o.phone || "")}</a></div>
      <div class="person-meta">🏠 ${escapeHtml(o.address || "")}, ${escapeHtml(o.city || "")} - ${escapeHtml(o.pincode || "")}</div>
      ${o.note ? `<div class="person-meta">📝 ${escapeHtml(o.note)}</div>` : ""}
      <div class="person-meta">${typeof o.lat === "number" ? "📍 Location mili hai" : "📍 Location nahi mili (sirf address)"} · ${when}</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <a class="btn-text" href="tel:${ph}">📞 Call</a>
        <a class="btn-text" href="https://wa.me/91${ph}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="btn-text" href="${escapeHtml(mapUrl(o))}" target="_blank" rel="noopener">🗺️ Map</a>
        <button class="btn-text" data-ocopy="${o.id}">📋 Copy</button>
      </div>
      ${next.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">${next.map(([st, t]) => `<button class="btn ${st === "cancelled" ? "btn-outline" : "btn-primary"}" style="width:auto;padding:8px 14px;" data-ost="${o.id}" data-to="${st}">${t}</button>`).join("")}</div>` : ""}
    </div>`;
  }).join("") : `<div class="empty-state"><div class="emoji">🛒</div>Is filter me koi order nahi.</div>`;
  $("ordersList").querySelectorAll("[data-ost]").forEach((b) => b.onclick = async () => {
    try { await updateDoc(doc(db, "adOrders", b.dataset.ost), { status: b.dataset.to, updatedAt: serverTimestamp() }); }
    catch (e) { showToast(friendlyError(e)); }
  });
  $("ordersList").querySelectorAll("[data-ocopy]").forEach((b) => b.onclick = async () => {
    const o = ordersAll.find((x) => x.id === b.dataset.ocopy); if (!o) return;
    const t = `Order: ${o.adTitle} × ${o.qty}\nNaam: ${o.name}\nMobile: ${o.phone}\nAddress: ${o.address}, ${o.city} - ${o.pincode}\nMap: ${mapUrl(o)}${o.note ? `\nNote: ${o.note}` : ""}`;
    try { await navigator.clipboard.writeText(t); showToast("Order ki detail copy ho gayi."); } catch (e) { showToast("Copy nahi ho paya."); }
  });
}

// ================= CURRENT AFFAIRS REMINDER =================
async function loadAffReminder() {
  try {
    const st = await aheadStatus(), lines = reminderText(st), box = $("affReminder");
    box.innerHTML = lines
      ? lines.map((l) => `<div style="color:var(--red);font-weight:700;margin-bottom:4px;">${escapeHtml(l)}</div>`).join("")
      : "✅ Aaj, kal aur parso — teeno din ki current affairs taiyar hain.";
    const btn = $("affNotifyBtn");
    if ("Notification" in window && Notification.permission === "default") { btn.style.display = "block"; btn.onclick = async () => { await Notification.requestPermission(); btn.style.display = "none"; loadAffReminder(); }; }
    if (lines) {   // har missing din ke liye din me ek baar hi alert
      const today = st[0].date;
      st.filter((x) => !x.exists).forEach((m) => {
        const key = `affRem:${today}:${m.date}`;
        try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch (e) { /* ignore */ }
        showToast(`${m.label} current affairs daalni hai`); notify("📰 Current Affairs reminder", `${m.label} current affairs abhi nahi daali.`);
      });
    }
  } catch (e) { $("affReminder").textContent = "Reminder check nahi ho paya."; }
}

// ================= EXPORT CSV =================
const stamp = () => new Date().toISOString().slice(0, 10);
const fmtTs = (ts) => (ts && ts.toDate) ? ts.toDate().toISOString().slice(0, 19).replace("T", " ") : "";
// Cells starting with = + - @ are prefixed with ' so Excel never runs them as a formula.
const csvCell = (v) => { let t = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
function downloadCsv(name, header, rows) {
  const csv = "\ufeff" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${name}-${stamp()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const fetchAll = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, ...d.data() }));
async function userMap() { const m = {}; (await fetchAll("users")).forEach((u) => { m[u.uid || u.id] = u; }); return m; }

async function exportUsers() {
  const [list, pts] = await Promise.all([fetchAll("users"), fetchAll("userPoints").catch(() => [])]);
  const P = {}; pts.forEach((p) => { P[p.uid || p.id] = p; });
  downloadCsv("users", ["UID", "Name", "Email", "Phone", "Role", "Room ID", "Blocked", "Points", "Total logins", "Joined"],
    list.map((u) => [u.uid || u.id, u.name, u.email, u.phone, ROLE_LABEL[u.role] || u.role, u.roomId || "", u.blocked ? "yes" : "", P[u.uid || u.id]?.points ?? 0, P[u.uid || u.id]?.totalLogins ?? 0, fmtTs(u.createdAt)]));
  return list.length;
}
async function exportRooms() {
  const [list, U] = await Promise.all([fetchAll("rooms"), userMap()]);
  downloadCsv("rooms", ["Room ID", "Name", "Flat", "City", "Address", "Room code", "Admin", "Admin phone", "Members", "Monthly rent (Rs)", "Status", "Created"],
    list.map((r) => [r.id, r.name, r.flatNumber, r.city, r.address, r.code, U[r.adminUid]?.name || r.adminUid, U[r.adminUid]?.phone || "", r.memberCount ?? "", (r.monthlyRent || 0) / 100, r.status, fmtTs(r.createdAt)]));
  return list.length;
}
async function exportProps() {
  const [list, U, links] = await Promise.all([fetchAll("properties"), userMap(), fetchAll("propertyLinks")]);
  const C = {}; links.filter((l) => l.status === "active").forEach((l) => { C[l.propertyId] = (C[l.propertyId] || 0) + 1; });
  downloadCsv("pg-hostel-malik", ["Property ID", "Type", "Name", "Owner", "Owner phone", "Contact phone", "City", "Address", "Total rooms/beds", "Code", "Status", "Connected rooms", "Registered"],
    list.map((p) => [p.id, TYPE_LABEL[p.propertyType] || p.propertyType, p.name, U[p.ownerUid]?.name || "", U[p.ownerUid]?.phone || "", p.phone, p.city, p.address, p.totalRooms || 0, p.code || "", p.status, C[p.id] || 0, fmtTs(p.createdAt)]));
  return list.length;
}
async function exportGifts() {
  const list = await fetchAll("giftClaims");
  downloadCsv("gift-claims", ["Claim ID", "UID", "Name", "Email", "Week", "Tasks done", "Tasks total", "Status", "Gift note", "Claimed", "Sent"],
    list.map((c) => [c.id, c.uid, c.name, c.email, c.week, c.done, c.total, c.status, c.giftNote || "", fmtTs(c.createdAt), fmtTs(c.sentAt)]));
  return list.length;
}
async function exportCable() {
  const list = (await fetchAll("cableClaims")).sort((a, b) => (a.number || 0) - (b.number || 0));
  downloadCsv("free-cable", ["#", "UID", "Name", "Phone", "Email", "Address", "City", "Pincode", "Status", "Note", "Claimed", "Sent"],
    list.map((c) => [c.number, c.uid, c.name, c.phone, c.email, c.address || "", c.city || "", c.pincode || "", c.status, c.note || "", fmtTs(c.createdAt), fmtTs(c.sentAt)]));
  return list.length;
}
async function exportOrders() {
  const list = (await fetchAll("adOrders")).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  downloadCsv("ad-orders", ["Order ID", "Ad", "Qty", "Name", "Phone", "Email", "Address", "City", "Pincode", "Lat", "Lng", "Map", "Note", "Status", "Team note", "Ordered"],
    list.map((o) => [o.id, o.adTitle, o.qty, o.name, o.phone, o.email, o.address, o.city, o.pincode, o.lat ?? "", o.lng ?? "", mapUrl(o), o.note || "", o.status, o.teamNote || "", fmtTs(o.createdAt)]));
  return list.length;
}
const wireExport = (id, fn, label) => $(id).addEventListener("click", withLoading($(id), async () => {
  try { const n = await fn(); showToast(`${label}: ${n} rows export ho gayi.`); } catch (e) { showToast(friendlyError(e)); }
}));
wireExport("exportUsers", exportUsers, "Users");
wireExport("exportRooms", exportRooms, "Rooms");
wireExport("exportProps", exportProps, "PG/Malik");
wireExport("exportGifts", exportGifts, "Gifts");
wireExport("exportCable", exportCable, "Cable");
wireExport("exportOrders", exportOrders, "Orders");
$("exportAll").addEventListener("click", withLoading($("exportAll"), async () => {
  try { await exportUsers(); await exportRooms(); await exportProps(); await exportGifts(); showToast("4 CSV files download ho gayi."); }
  catch (e) { showToast(friendlyError(e)); }
}));
