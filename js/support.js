// support.js — ❓ Help, 📝 Shikayat (complaint), 📋 meri requests aur 📱 mobile number add/badlo — ek hi sheet me.
//   complaints/{id}  {uid, name, email, phone, role, type:"help"|"complaint", category, message, status:"open"|"resolved",
//                     reply, repliedAt, createdAt}   — Vikka Team "Help" tab me dekhti aur jawab deti hai.
// Login ke bina sirf FAQ dikhta hai.
import { db } from "./firebase-config.js";
import {
  doc, addDoc, updateDoc, collection, query, where, limit, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { escapeHtml, showToast, friendlyError, validateMobile, formatDate } from "./common.js";
import { findBadWord, BAD_MSG } from "./badwords.js";

export const CATEGORIES = ["Chat / kisi user ki shikayat", "Room ka hisaab", "Login / account", "Free cable / gift", "App chal nahi raha (bug)", "Dusra"];
const FAQ = [
  ["Room code kaise milega / join kaise karein?", "Room Admin apna room banata hai to use code (RM-XXXXX) milta hai. Student/Roommate 'Join a Room' me wo code daalkar request bhejta hai, Room Admin approve karta hai."],
  ["Balance kaise nikalta hai?", "Balance = jo aapne apni jeb se bhara + payments diye/mile − aapka share. Plus (+) matlab aapko milna hai, minus matlab aapko dena hai."],
  ["Daily points kaise milte hain?", "Har din (raat 12 baje se) pehle login par +10 points. Header me ⭐ me total dikhta hai."],
  ["Free C-to-C cable offer kya hai?", "Naye app ke launch par join karne wale sabko ek C-to-C fast charging data cable free (jab tak Vikka Team offer chalu rakhe). Join karte hi aapka number mil jata hai, phir dashboard ke banner me address bharo."],
  ["Password bhool gaya / Gmail se login?", "Login screen par 'Forgot Password?' dabao. Ya 'Google se login' se seedha Gmail account se aa jao."],
  ["Mera account block ho gaya.", "Gandi bhasha ya galat vyavahar par Vikka Team account block kar sakti hai. 'Shikayat' tab me apni baat likho, team dekhegi."],
  ["Chat me galat shabd kyun nahi jaa rahe?", "Gaali / galat shabd ka prayog mana hai. Izzat se likhoge to message chala jayega."]
];
const TABS = [["help", "❓ Help"], ["complaint", "📝 Shikayat"], ["mine", "📋 Meri requests"], ["mobile", "📱 Mobile"]];

let open = null; // sirf ek sheet ek samay

/** ctx = { user, profile, tab?, onProfile? }  — user null ho to sirf FAQ. */
export function openSupport(ctx = {}) {
  if (open) open.remove();
  const { user, profile = {} } = ctx;
  let tab = ctx.tab || "help";
  const ov = document.createElement("div");
  ov.className = "overlay";
  open = ov;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); if (open === ov) open = null; };
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });

  const tabs = user ? TABS : [TABS[0]];
  function draw() {
    ov.innerHTML = `<div class="sheet" style="max-width:520px;">
      <div class="row" style="margin-bottom:12px;"><div class="sheet-title" style="margin:0;">Madad aur Shikayat</div><button class="btn-text" id="spX" aria-label="Band karo">✕</button></div>
      <div class="chip-group" style="margin-bottom:14px;">${tabs.map(([k, l]) => `<div class="chip ${k === tab ? "active" : ""}" data-t="${k}">${l}</div>`).join("")}</div>
      <div id="spBody"></div></div>`;
    ov.querySelector("#spX").onclick = close;
    ov.querySelectorAll("[data-t]").forEach((c) => c.onclick = () => { tab = c.dataset.t; draw(); });
    ({ help: drawHelp, complaint: drawComplaint, mine: drawMine, mobile: drawMobile })[tab](ov.querySelector("#spBody"));
  }

  function ticketForm(body, type, withCategory) {
    const word = type === "complaint" ? "Shikayat" : "Sawal";
    body.insertAdjacentHTML("beforeend", `
      <div id="tkErr" class="auth-error hidden"></div>
      <form id="tkForm">
        ${withCategory ? `<div class="field"><label>Kis baare me?</label><select id="tkCat">${CATEGORIES.map((c) => `<option>${escapeHtml(c)}</option>`).join("")}</select></div>` : ""}
        <div class="field"><label>Apna ${word} likho</label><textarea id="tkMsg" rows="4" maxlength="500" required placeholder="Saaf aur izzat se likho…"></textarea></div>
        <button type="submit" class="btn btn-primary" id="tkSend">Team ko bhejo</button>
      </form>`);
    const err = (m) => { const e = body.querySelector("#tkErr"); e.textContent = m; e.classList.remove("hidden"); };
    body.querySelector("#tkForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const message = body.querySelector("#tkMsg").value.trim();
      const category = withCategory ? body.querySelector("#tkCat").value : "Help";
      if (message.length < 5) return err("Thoda detail me likho (kam se kam 5 akshar).");
      if (findBadWord(message)) return err(BAD_MSG);
      const btn = body.querySelector("#tkSend"); btn.disabled = true;
      try {
        await addDoc(collection(db, "complaints"), {
          uid: user.uid, name: String(profile.name || user.displayName || "").slice(0, 80), email: String(profile.email || user.email || "").slice(0, 120),
          phone: String(profile.phone || "").slice(0, 15), role: String(profile.role || "").slice(0, 20),
          type, category: category.slice(0, 40), message, status: "open", createdAt: serverTimestamp()
        });
        showToast("Team tak pahunch gaya ✅ Jaldi jawab milega.");
        tab = "mine"; draw();
      } catch (ex) { err(friendlyError(ex)); btn.disabled = false; }
    });
  }

  function drawHelp(body) {
    body.innerHTML = FAQ.map(([q, a]) => `<details class="faq"><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("")
      + (user ? `<div class="section-title">Jawab nahi mila? Sawal poochho</div>` : `<div class="person-meta" style="margin-top:12px;">Sawal ya shikayat bhejne ke liye pehle login karo.</div>`);
    if (user) ticketForm(body, "help", false);
  }
  function drawComplaint(body) {
    body.innerHTML = `<div class="person-meta" style="margin-bottom:12px;">Kisi user, room ya app se pareshani ho to yahan likho. Vikka Team dekhkar jawab degi.</div>`;
    ticketForm(body, "complaint", true);
  }
  async function drawMine(body) {
    body.innerHTML = `<div class="person-meta">Loading…</div>`;
    try {
      const snap = await getDocs(query(collection(db, "complaints"), where("uid", "==", user.uid), limit(30)));
      const list = snap.docs.map((d) => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      body.innerHTML = list.length ? list.map((t) => `
        <div class="tk">
          <div class="row"><b>${t.type === "complaint" ? "📝 Shikayat" : "❓ Sawal"} · ${escapeHtml(t.category || "")}</b>
            <span class="pill ${t.status === "resolved" ? "pill-green" : "pill-orange"}">${t.status === "resolved" ? "Hal ho gaya" : "Dekh rahe hain"}</span></div>
          <div class="person-meta">${t.createdAt ? formatDate(t.createdAt) : ""}</div>
          <div style="margin:6px 0;white-space:pre-wrap;">${escapeHtml(t.message)}</div>
          ${t.reply ? `<div class="tk-reply"><b>Team ka jawab:</b> ${escapeHtml(t.reply)}</div>` : ""}
        </div>`).join("") : `<div class="empty-state"><div class="emoji">📋</div>Abhi koi request nahi bheji.</div>`;
    } catch (e) { body.innerHTML = `<div class="empty-state">${escapeHtml(friendlyError(e))}</div>`; }
  }
  function drawMobile(body) {
    body.innerHTML = `<div class="person-meta" style="margin-bottom:12px;">Mobile number ka use sirf aapse sampark (aur free cable / gift delivery) ke liye hota hai.</div>
      <div id="mbErr" class="auth-error hidden"></div>
      <form id="mbForm"><div class="field"><label>Mobile number (10 ank)</label>
        <input type="tel" id="mbNum" maxlength="10" inputmode="numeric" required value="${escapeHtml(profile.phone || "")}" placeholder="98XXXXXXXX"></div>
        <button class="btn btn-primary" id="mbSave" type="submit">${profile.phone ? "Number badlo" : "Number add karo"}</button></form>`;
    body.querySelector("#mbForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const phone = body.querySelector("#mbNum").value.trim(), er = body.querySelector("#mbErr");
      if (!validateMobile(phone)) { er.textContent = "Sahi 10 ank ka mobile number likho (6-9 se shuru)."; er.classList.remove("hidden"); return; }
      const btn = body.querySelector("#mbSave"); btn.disabled = true;
      try {
        await updateDoc(doc(db, "users", user.uid), { phone, updatedAt: serverTimestamp() });
        profile.phone = phone;
        if (ctx.onProfile) ctx.onProfile(profile);
        showToast("Mobile number save ho gaya ✅");
        btn.textContent = "Number badlo"; btn.disabled = false; er.classList.add("hidden");
      } catch (ex) { er.textContent = friendlyError(ex); er.classList.remove("hidden"); btn.disabled = false; }
    });
  }

  draw();
  return { close };
}

/** Header ke ❓ button ko jodta hai. getCtx() har click par taaza user/profile deta hai. */
export function bindHelpButton(btn, getCtx) {
  if (btn) btn.addEventListener("click", () => openSupport(getCtx ? getCtx() : {}));
}
