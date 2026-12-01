// chat/chat.js — Mukharji Nagar group + personal chats.
import { auth, db, ROOT_PATH } from "../js/firebase-config.js";
import { requireAuth } from "../js/auth.js";
import { escapeHtml, showToast, friendlyError } from "../js/common.js";
import { findBadWord, BAD_MSG } from "../js/badwords.js";
import { openSupport } from "../js/support.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import {
  GROUP_NAME, listenGroupName, MAX_LEN, listenGroup, sendGroup, deleteGroupMessage, dmId, listenInbox, listenChat,
  listenDmMessages, chatExists, sendDm, markRead, setBlocked, isUnread
} from "../js/chat-data.js";

const $ = (id) => document.getElementById(id);
const DASH = { roomAdmin: "admin/dashboard.html", landlord: "landlord/dashboard.html", roommate: "roommate/dashboard.html" };
let groupName = GROUP_NAME, me = null, myProfileDoc = null, isTeam = false, view = "group";
let unsubDm = null, unsubChat = null, curOther = null, curChat = null, inbox = [];

requireAuth({
  onReady: async (user, profile) => {
    $("loader").classList.add("hidden");
    $("backBtn").onclick = () => { if (view === "dm") openInbox(); else location.href = ROOT_PATH + (DASH[profile.role] || "index.html"); };
    if (profile.blocked) { $("blockedView").classList.remove("hidden"); $("blockedBack").onclick = () => location.href = ROOT_PATH + (DASH[profile.role] || "index.html"); return; }
    me = { uid: user.uid, name: profile.name || user.displayName || "User" };
    myProfileDoc = profile;
    $("helpBtn").onclick = () => openSupport({ user, profile: myProfileDoc });
    try { const t = await getDoc(doc(db, "appConfig", "team")); isTeam = t.exists() && (t.data().adminUids || []).includes(user.uid); } catch (e) { isTeam = false; }
    $("chatApp").classList.remove("hidden");
    listenGroup(renderGroup);
    listenGroupName((n) => {            // Vikka Team ne naam badla to turant badlo
      groupName = n;
      document.title = n + " — Chat";
      $("groupTab").textContent = "👥 " + n;
      $("groupInput").placeholder = n + " me message likho…";
      if (view === "group") $("topTitle").textContent = n;
    });
    listenInbox(me.uid, (list) => { inbox = list; renderInbox(); });
    const to = new URLSearchParams(location.search).get("to");   // optional deep-link: chat/index.html?to=<uid>
    if (to && to !== me.uid) openDmByUid(to);
  }
});

// ---------- tabs / views ----------
function setView(v) {
  view = v;
  $("v-group").style.display = v === "group" ? "flex" : "none";
  $("v-inbox").classList.toggle("hidden", v !== "inbox");
  $("v-dm").style.display = v === "dm" ? "flex" : "none";
  $("tabs").style.display = v === "dm" ? "none" : "flex";
  $("blockBtn").classList.toggle("hidden", v !== "dm");
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.v === v));
  if (v !== "dm") { $("topTitle").textContent = v === "group" ? groupName : "Personal chats"; $("topSub").textContent = v === "group" ? "Sab yahan baat kar sakte hain" : "Aapki 1-to-1 baatein"; }
}
document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => { closeDm(); setView(b.dataset.v); if (b.dataset.v === "group") scrollBottom("groupMsgs", true); }));

const fmtTime = (ts) => { const d = ts?.toDate ? ts.toDate() : (ts?.seconds ? new Date(ts.seconds * 1000) : null); return d ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; };
function scrollBottom(id, force) {
  const el = $(id); if (!el) return;
  if (force || el.scrollHeight - el.scrollTop - el.clientHeight < 140) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
}

// ---------- group ----------
function renderGroup(list, err) {
  const box = $("groupMsgs");
  if (err) { box.innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(err))}</div>`; return; }
  const first = !box.dataset.ready; box.dataset.ready = "1";
  box.innerHTML = list.length ? list.map((m) => {
    const mine = m.uid === me.uid;
    return `<div class="msg ${mine ? "me" : ""}">
      ${mine ? "" : `<span class="nm" data-uid="${escapeHtml(m.uid)}" data-name="${escapeHtml(m.name)}">${escapeHtml(m.name)}</span>`}
      <div class="tx">${escapeHtml(m.text)}</div>
      <div class="tm">${fmtTime(m.createdAt)}${(mine || isTeam) ? `<button class="del" data-del="${m.id}">Delete</button>` : ""}</div></div>`;
  }).join("") : `<div class="empty-state"><div class="emoji">👋</div>Abhi koi message nahi. Pehla message aap bhejo!</div>`;
  box.querySelectorAll(".nm").forEach((n) => n.onclick = () => openUserSheet(n.dataset.uid, n.dataset.name));
  box.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("Ye message delete karein?")) return;
    try { await deleteGroupMessage(b.dataset.del); } catch (e) { showToast(friendlyError(e)); }
  });
  scrollBottom("groupMsgs", first);
}
let sending = false;
$("groupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("groupInput").value.trim();
  if (!text || sending) return;
  if (findBadWord(text)) { showToast(BAD_MSG); return; }   // galat shabd: message bheja hi nahi jata
  sending = true; $("groupSend").disabled = true;
  try { await sendGroup(me, text.slice(0, MAX_LEN)); $("groupInput").value = ""; scrollBottom("groupMsgs", true); }
  catch (err) { showToast(friendlyError(err)); }
  setTimeout(() => { sending = false; $("groupSend").disabled = false; }, 1200);   // light anti-spam
});
$("groupInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("groupForm").requestSubmit(); } });

// ---------- tap a name ----------
let sheetUser = null;
function openUserSheet(uid, name) {
  if (uid === me.uid) return;
  sheetUser = { uid, name }; $("usName").textContent = name; $("userSheet").classList.remove("hidden");
}
$("usClose").onclick = () => $("userSheet").classList.add("hidden");
$("usChat").onclick = () => { $("userSheet").classList.add("hidden"); openDm(sheetUser); };

// ---------- inbox ----------
function otherOf(chat) {
  const uid = chat.members.find((x) => x !== me.uid);
  return { uid, name: chat.names?.[uid] || "User" };
}
function renderInbox() {
  $("inboxDot").classList.toggle("hidden", !inbox.some((c) => isUnread(c, me.uid)));
  $("v-inbox").innerHTML = inbox.length ? inbox.map((c) => {
    const o = otherOf(c), un = isUnread(c, me.uid);
    return `<div class="row-chat" data-uid="${escapeHtml(o.uid)}" data-name="${escapeHtml(o.name)}">
      <div class="av">${escapeHtml((o.name[0] || "?").toUpperCase())}</div>
      <div class="who ${un ? "unread" : ""}"><b>${escapeHtml(o.name)}</b><span>${c.lastBy === me.uid ? "Aap: " : ""}${escapeHtml(c.lastText || "")}</span></div>
      ${un ? `<div class="ud"></div>` : ""}</div>`;
  }).join("") : `<div class="empty-state"><div class="emoji">💬</div>Abhi koi personal chat nahi.<br>Group me kisi ke naam par tap karke shuru karo.</div>`;
  $("v-inbox").querySelectorAll(".row-chat").forEach((r) => r.onclick = () => openDm({ uid: r.dataset.uid, name: r.dataset.name }));
}
function openInbox() { closeDm(); setView("inbox"); }

// ---------- DM ----------
function closeDm() { if (unsubDm) unsubDm(); if (unsubChat) unsubChat(); unsubDm = unsubChat = null; curOther = curChat = null; }
async function openDmByUid(uid) {
  try { const u = await getDoc(doc(db, "users", uid)); openDm({ uid, name: u.exists() ? u.data().name : "User" }); }
  catch (e) { openDm({ uid, name: "User" }); }
}
async function openDm(other) {
  closeDm(); curOther = other; curChat = null;
  setView("dm");
  $("topTitle").textContent = other.name; $("topSub").textContent = "Personal chat";
  $("dmMsgs").innerHTML = ""; renderDmComposer();
  const id = dmId(me.uid, other.uid);
  unsubChat = listenChat(id, (c) => { curChat = c; renderDmComposer(); if (c && isUnread(c, me.uid)) markRead(id, me.uid); });
  attachMessages(id);
}
async function attachMessages(id) {
  if (unsubDm) unsubDm();
  if (!(await chatExists(id))) { $("dmMsgs").innerHTML = `<div class="empty-state"><div class="emoji">👋</div>${escapeHtml(curOther.name)} ko pehla message bhejo.</div>`; unsubDm = null; return; }
  const first = { v: true };
  unsubDm = listenDmMessages(id, (list) => {
    $("dmMsgs").innerHTML = list.map((m) => `<div class="msg ${m.uid === me.uid ? "me" : ""}"><div class="tx">${escapeHtml(m.text)}</div><div class="tm">${fmtTime(m.createdAt)}</div></div>`).join("");
    scrollBottom("dmMsgs", first.v); first.v = false;
  });
}
function renderDmComposer() {
  const wrap = $("dmComposerWrap"), blockedBy = curChat?.blockedBy || [];
  const iBlocked = blockedBy.includes(me.uid);
  $("blockBtn").textContent = iBlocked ? "✅ Unblock" : "🚫 Block";
  if (blockedBy.length) {
    wrap.innerHTML = `<div class="locked">${iBlocked ? "Aapne is user ko block kiya hai. Unblock karke dobara baat karo." : "Is chat me abhi message nahi bhej sakte."}</div>`;
    return;
  }
  if (wrap.querySelector("form")) return;   // keep typed text while snapshots arrive
  wrap.innerHTML = `<form class="composer" id="dmForm"><textarea id="dmInput" rows="1" maxlength="500" placeholder="Message likho…"></textarea><button class="send" id="dmSend" type="submit">Send</button></form>`;
  const form = $("dmForm"); let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("dmInput").value.trim();
    if (!text || busy) return;
    if (findBadWord(text)) { showToast(BAD_MSG); return; }
    busy = true; $("dmSend").disabled = true;
    try {
      const id = await sendDm(me, curOther, text.slice(0, MAX_LEN));
      $("dmInput").value = "";
      if (!unsubDm) attachMessages(id);          // first message just created the chat
    } catch (err) { showToast(friendlyError(err)); }
    setTimeout(() => { busy = false; $("dmSend").disabled = false; }, 1000);
  });
  $("dmInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
}
$("blockBtn").addEventListener("click", async () => {
  if (!curChat) { showToast("Pehle ek message bhejo ya paao, phir block kar sakte ho."); return; }
  const iBlocked = (curChat.blockedBy || []).includes(me.uid);
  if (!confirm(iBlocked ? "Unblock karein?" : "Is user ko block karein? Dono taraf se message band ho jayenge.")) return;
  try { await setBlocked(curChat, me.uid, !iBlocked); } catch (e) { showToast(friendlyError(e)); }
});
