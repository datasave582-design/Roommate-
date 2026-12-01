import { db, ROOT_PATH } from "../js/firebase-config.js";
import { requireAuth, logoutUser } from "../js/auth.js";
import { formatMoney, showToast, friendlyError, withLoading, escapeHtml, formatDate, monthKey, monthLabel } from "../js/common.js";
import {
  requestJoinRoom, listenRoom, listenMembers, listenExpenses, listenPayments, listenSettlements,
  computeBalances, suggestSettlements, settlementsForMonth, totalDue, listenMyNotifications, markNotificationRead, markAllNotificationsRead
} from "../js/room-data.js";
import { onSnapshot, doc, collection, query, where, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

import { mountStudy } from "../js/study.js";
import { initModeSwitch } from "../js/mode.js";
import { mountAds } from "../js/ads.js";
import { mountPoints } from "../js/points.js";
import { mountCableBanner } from "../js/cable.js";
import { mountReferCard } from "../js/refer.js";
import { bindHelpButton, openSupport } from "../js/support.js";

const $ = (id) => document.getElementById(id);
let currentUser = null, myProfile = null, roomId = null, roomData = null, members = [], expenses = [], payments = [], settlements = [];
let selectedMonth = monthKey();
let hasRoom = false, roomChecked = false, pendingReq = false, modeCtl = null;
bindHelpButton($("helpBtn"), () => ({ user: currentUser, profile: myProfile, onProfile: () => recomputeAndRender() }));

requireAuth({
  expectedRole: "roommate",
  onReady: async (user, profile) => {
    currentUser = user; myProfile = profile;
    mountStudy($("tab-study"), user);
    mountPoints($("ptsChip"), user.uid);   // +10 points once per day
    mountCableBanner($("cableBanner"), user, profile);   // free C-to-C fast charging data cable
    mountReferCard($("referCard"), user, profile);   // 5 dost refer = free cable
    modeCtl = initModeSwitch(applyMode, profile.roomId ? "room" : "study");
    $("loader").classList.add("hidden");
    roomChecked = true;
    if (profile.roomId) {
      bootRoom(profile.roomId);
    } else {
      watchForPendingOrApproval();
    }
  }
});

function watchForPendingOrApproval() {
  // Show the join form immediately as the default state so there's no blank
  // flash while we wait for the (usually near-instant) snapshot below to
  // tell us whether a pending request already exists.
  renderNoRoom();
  const q = query(collection(db, "joinRequests"), where("uid", "==", currentUser.uid), where("status", "==", "pending"));
  onSnapshot(q, (snap) => {
    pendingReq = !snap.empty;
    renderNoRoom();
  });
  // Watch own profile for roomId appearing after approval
  onSnapshot(doc(db, "users", currentUser.uid), (snap) => {
    const data = snap.data();
    if (data && data.roomId) {
      $("joinOverlay").classList.add("hidden");
      $("pendingOverlay").classList.add("hidden");
      bootRoom(data.roomId);
    }
  });
}

// No room yet: join screen / "request sent" screen, or Studies-only (app opens with just the Study Hub).
function renderNoRoom() {
  if (hasRoom || !roomChecked) return;
  const studyOnly = appMode === "study";
  $("app").classList.toggle("hidden", !studyOnly);
  $("joinOverlay").classList.toggle("hidden", studyOnly || pendingReq);
  $("pendingOverlay").classList.toggle("hidden", studyOnly || !pendingReq);
  $("notifBtn").classList.toggle("hidden", studyOnly);
  if (studyOnly) {
    $("roomNameText").textContent = "Studies";
    $("greetText").textContent = "Hello, " + (myProfile?.name || "") + " 👋";
  }
}
["studyOnlyBtn", "studyOnlyBtn2"].forEach((id) => $(id).addEventListener("click", () => modeCtl && modeCtl.setMode("study")));

$("joinForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  await withLoading($("joinBtn"), async () => {
    try {
      await requestJoinRoom(currentUser.uid, $("joinCode").value.trim().toUpperCase(), myProfile);
      $("joinError").classList.add("hidden");
      showToast("Request sent to Room Admin.");
    } catch (err) {
      const el = $("joinError");
      el.textContent = err.message || friendlyError(err);
      el.classList.remove("hidden");
    }
  })();
});

let booted = false;
function bootRoom(id) {
  if (booted) return;
  booted = true;
  hasRoom = true;
  $("joinOverlay").classList.add("hidden");
  $("pendingOverlay").classList.add("hidden");
  $("notifBtn").classList.remove("hidden");
  roomId = id;
  $("app").classList.remove("hidden");
  populateMonthSelect();

  listenRoom(roomId, (room) => {
    if (!room) return;
    roomData = room;
    $("roomNameText").textContent = room.name;
    renderRentInfo(room);
    $("greetText").textContent = "Hello, " + (myProfile.name || "") + " 👋";
    recomputeAndRender();
  });
  // If the Room Admin removes this person, show a clear message instead of an empty app.
  onSnapshot(doc(db, "rooms", roomId, "members", currentUser.uid), (snap) => {
    const gone = snap.exists() && snap.data().status === "inactive";
    $("removedOverlay").classList.toggle("hidden", !gone);
    $("app").classList.toggle("hidden", gone);
  }, () => {});
  listenMembers(roomId, (m) => { members = m; recomputeAndRender(); });
  listenMyNotifications(currentUser.uid, renderNotifications);
  listenSettlements(roomId, (list) => { settlements = list; recomputeAndRender(); }, () => {});
  subscribeMonth(selectedMonth);
}

let unsubExp = null, unsubPay = null;
function subscribeMonth(mk) {
  if (unsubExp) unsubExp();
  if (unsubPay) unsubPay();
  unsubExp = listenExpenses(roomId, mk, (list) => { expenses = list; recomputeAndRender(); });
  unsubPay = listenPayments(roomId, mk, (list) => { payments = list; recomputeAndRender(); });
}
function populateMonthSelect() {
  const opts = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mk = monthKey(d);
    opts.push(`<option value="${mk}">${monthLabel(mk)}</option>`);
  }
  $("expMonthSelect").innerHTML = opts.join("");
  $("expMonthSelect").addEventListener("change", (e) => { selectedMonth = e.target.value; subscribeMonth(selectedMonth); });
}

function recomputeAndRender() {
  if (!members.length) return;
  const active = members.filter(m => m.status === "active");
  const balances = computeBalances(active, expenses, payments, settlementsForMonth(settlements, selectedMonth), roomData?.adminUid);
  const mine = balances.find(b => b.uid === currentUser.uid) || { share: 0, paid: 0, balance: 0 };
  const totalExpenses = expenses.filter(e => !e.archived).reduce((s, e) => s + e.amountPaise, 0);

  const balEl = $("myBalance");
  balEl.textContent = mine.balance > 0 ? `+${formatMoney(mine.balance)} Credit` : mine.balance < 0 ? `${formatMoney(Math.abs(mine.balance))} Due` : "✅ Settled";
  balEl.style.color = mine.balance > 0 ? "var(--green)" : mine.balance < 0 ? "var(--red)" : "var(--text)";

  $("statShare").textContent = formatMoney(mine.share);
  $("statMyPaid").textContent = formatMoney(mine.paid);
  $("statRoomExp").textContent = formatMoney(totalExpenses);
  $("statRoomPending").textContent = formatMoney(totalDue(balances));

  const recent = expenses.filter(e => !e.archived).slice(0, 6);
  $("recentExpenses").innerHTML = recent.length ? recent.map(e => `
    <div class="expense-row"><div><div class="expense-title">${escapeHtml(e.title)}</div>
    <div class="expense-meta">${escapeHtml(e.category)} · ${escapeHtml(memberName(e.paidBy))} ne diya · ${formatDate(e.date)}</div></div>
    <div class="expense-amt">${formatMoney(e.amountPaise)}</div></div>`).join("")
    : `<div class="empty-state"><div class="emoji">📋</div>No expenses yet this month.</div>`;
  const allActive = expenses.filter(e => !e.archived);
  $("expensesList").innerHTML = allActive.length ? allActive.map(e => `
    <div class="expense-row"><div><div class="expense-title">${escapeHtml(e.title)}</div>
    <div class="expense-meta">${escapeHtml(e.category)} · ${escapeHtml(memberName(e.paidBy))} ne diya · ${formatDate(e.date)}</div></div>
    <div class="expense-amt">${formatMoney(e.amountPaise)}</div></div>`).join("")
    : `<div class="empty-state"><div class="emoji">📋</div>No expenses this month.</div>`;

  $("balanceList").innerHTML = balances.map(b => {
    const pill = b.balance > 0 ? `<span class="pill pill-green">+${formatMoney(b.balance)}</span>` : b.balance < 0 ? `<span class="pill pill-red">${formatMoney(Math.abs(b.balance))}</span>` : `<span class="pill pill-gray">✅</span>`;
    return `<div class="person-row"><div><div class="person-name">${escapeHtml(b.name)}${b.uid === currentUser.uid ? " (You)" : ""}</div>
    <div class="person-meta">Share ${formatMoney(b.share)} · Bhara ${formatMoney(b.paid)}</div></div>${pill}</div>`;
  }).join("");

  const transfers = suggestSettlements(balances);
  $("settlementsList").innerHTML = transfers.length ? transfers.map(t => {
    const mineRow = t.fromUid === currentUser.uid || t.toUid === currentUser.uid;
    return `<div class="person-row"><div class="person-meta" style="font-size:0.88rem;color:var(--text);${mineRow ? "font-weight:700;" : ""}">
      <b>${t.fromUid === currentUser.uid ? "Aap" : escapeHtml(t.fromName)}</b> → <b>${t.toUid === currentUser.uid ? "Aap" : escapeHtml(t.toName)}</b></div>
      <div class="expense-amt">${formatMoney(t.amountPaise)}</div></div>`;
  }).join("") : `<div class="empty-state"><div class="emoji">✅</div>Sab settled hai.</div>`;

  $("profileCard").innerHTML = `
    <div class="person-row"><div class="person-meta">Name</div><div class="person-name">${escapeHtml(myProfile.name)}</div></div>
    <div class="person-row"><div class="person-meta">Mobile</div><div class="person-name">${escapeHtml(myProfile.phone || "—")} <button class="btn-text" id="editMobileBtn">${myProfile.phone ? "Badlo" : "➕ Add karo"}</button></div></div>
    <div class="person-row"><div class="person-meta">Email</div><div class="person-name">${escapeHtml(myProfile.email)}</div></div>
    <div class="person-row"><div class="person-meta">Role</div><div class="person-name">Student Corner</div></div>
    <button class="btn btn-outline" id="profileHelpBtn" style="margin-top:14px;">❓ Help / 📝 Shikayat</button>`;
  const ctx = (tab) => () => openSupport({ user: currentUser, profile: myProfile, tab, onProfile: () => recomputeAndRender() });
  $("editMobileBtn").onclick = ctx("mobile");
  $("profileHelpBtn").onclick = ctx("help");
}

function memberName(uid) {
  const m = members.find(x => x.uid === uid);
  return m ? m.profile.name : "—";
}

function renderRentInfo(room) {
  $("rentInfo").innerHTML = `
    <div class="person-row"><div class="person-meta">Monthly Rent</div><div class="person-name">${formatMoney(room.monthlyRent || 0)}</div></div>
    <div class="person-row"><div class="person-meta">Due Date</div><div class="person-name">${room.rentDueDate ? room.rentDueDate + " of every month" : "—"}</div></div>`;
}

function renderNotifications(list) {
  const unread = list.filter(n => !n.read).length;
  $("notifDot").classList.toggle("hidden", unread === 0);
  $("notifList").innerHTML = list.length ? list.map(n => `
    <div class="expense-row" data-notif="${n.id}" style="opacity:${n.read ? 0.6 : 1};">
      <div><div class="expense-title">${escapeHtml(n.title)}</div><div class="expense-meta">${escapeHtml(n.message)} · ${formatDate(n.createdAt)}</div></div>
    </div>`).join("") : `<div class="empty-state"><div class="emoji">🔔</div>No notifications</div>`;
  $("notifList").querySelectorAll("[data-notif]").forEach(el => el.onclick = () => markNotificationRead(currentUser.uid, el.dataset.notif));
  window.__latestNotifs = list;
}
$("notifBtn").addEventListener("click", () => $("notifOverlay").classList.remove("hidden"));
$("notifOverlay").addEventListener("click", (e) => { if (e.target.id === "notifOverlay") e.target.classList.add("hidden"); });
$("markAllReadBtn").addEventListener("click", () => markAllNotificationsRead(currentUser.uid, window.__latestNotifs || []));

document.querySelectorAll(".nav-item").forEach(item => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach(i => i.classList.remove("active"));
    item.classList.add("active");
    roomTab = item.dataset.tab;
    showRoomTab();
  });
});
// Roommate / Studies switch: room tabs and the Study Hub never show together.
let roomTab = "home", appMode = "room";
const ROOM_TABS = ["home", "expenses", "balance", "profile"];
function showRoomTab() {
  ROOM_TABS.forEach(t => $("tab-" + t).classList.toggle("hidden", appMode !== "room" || t !== roomTab));
  $("tab-study").classList.toggle("hidden", appMode !== "study");
}
let adsCtl = null;
function applyMode(mode) { appMode = mode; if (!adsCtl) adsCtl = mountAds($("adSlot"), mode === "study" ? "study" : "room"); else adsCtl.setPlacement(mode === "study" ? "study" : "room"); showRoomTab(); renderNoRoom(); }
// Removed from a room: let the person detach from it and join a different room with a new code.
// (Their old room history stays with that room; they only drop the link on their own profile.)
$("leaveRoomBtn").addEventListener("click", () => withLoading($("leaveRoomBtn"), async () => {
  try {
    await updateDoc(doc(db, "users", currentUser.uid), { roomId: null, updatedAt: serverTimestamp() });
    location.reload();
  } catch (err) {
    showToast(friendlyError(err));
  }
})());
const doLogout = async () => { await logoutUser(); window.location.href = ROOT_PATH + "index.html"; };
$("logoutBtn").addEventListener("click", doLogout);
$("removedLogoutBtn").addEventListener("click", doLogout);
