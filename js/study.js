// study.js — Study Hub: goals + syllabus, daily tasks with time, morning motivation,
// focus timer, notes, mock-test log and progress. Data is private per user:
// users/{uid}/study_* (see firestore.rules).
import { db, ROOT_PATH } from "./firebase-config.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, setDoc, onSnapshot, query, where, orderBy, limit, getDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { showToast, escapeHtml as esc } from "./common.js";
import { askAI } from "./study-ai.js";
import { uploadStudyDoc, openStudyDoc, deleteStudyDoc, fmtSize, DOC_MAX_MB, DOC_MAX_FILES, DOC_ACCEPT } from "./study-docs.js";

const TEAM = "Vikka"; // gift team name shown to students

// ---------- Exam templates (subject:topic,topic;...) ----------
const T = (s) => Object.fromEntries(s.split(";").map(x => { const [a, b] = x.split(":"); return [a, b.split(",")]; }));
const UPSC = "History:Ancient India,Medieval India,Modern India,Art & Culture;Polity:Constitution,Parliament,Judiciary,Federalism;Geography:Physical,Indian Geography,Climate,Resources;Economy:Basics,Banking,Budget,Agriculture;Environment:Ecology,Biodiversity,Climate Change;Science & Tech:Space,Biotech,IT;Current Affairs:Daily Newspaper,Monthly Revision;CSAT:Comprehension,Maths,Reasoning;Optional & Essay:Optional Syllabus,Essay Practice";
const SSC = "Maths:Arithmetic,Algebra,Geometry,Trigonometry,Data Interpretation;Reasoning:Analogy,Series,Coding-Decoding,Puzzles;English:Grammar,Vocabulary,Comprehension;General Awareness:History,Polity,Geography,Science,Current Affairs";
const EXAMS = {
  "UPSC (IAS)": T(UPSC),
  "IPS": T(UPSC + ";Physical & Interview:Physical Fitness,Interview / Personality Test"),
  "UPSSSC PET": T("Hindi:Grammar,Comprehension;Maths:Arithmetic,Mensuration;Reasoning:Series,Coding-Decoding;General Knowledge:History,Polity,Geography,Science;UP GK:UP History,UP Geography,UP Schemes;Current Affairs:Monthly Revision"),
  "SSC CGL": T(SSC),
  "SSC CHSL": T(SSC),
  "Banking (IBPS/SBI)": T("Quant:Simplification,DI,Arithmetic;Reasoning:Puzzles,Seating,Syllogism;English:Grammar,Reading Comprehension,Cloze Test;Banking Awareness:Banking Basics,RBI & Policies;Computer:Basics,Networking"),
  "Railway (RRB)": T("Maths:Arithmetic,Algebra,Geometry;Reasoning:Series,Coding-Decoding,Puzzles;General Science:Physics,Chemistry,Biology;General Awareness:History,Polity,Geography,Current Affairs"),
  "NEET": T("Physics:Mechanics,Electricity,Optics,Modern Physics;Chemistry:Physical,Organic,Inorganic;Biology:Botany,Zoology,Human Physiology,Genetics"),
  "JEE": T("Physics:Mechanics,Electrodynamics,Optics,Modern Physics;Chemistry:Physical,Organic,Inorganic;Maths:Algebra,Calculus,Coordinate Geometry,Trigonometry"),
  "Custom Goal": {}
};

const QUOTES = [
  ["Aaj ka ek ghanta, kal ki kamyabi ki neev hai.", "Subah ki shuruaat"],
  ["Jo aaj mehnat karta hai, kal uska naam hota hai.", "Focus"],
  ["Discipline hi motivation se bada hota hai. Bas shuru karo.", "Habit"],
  ["Chhote chhote din milke bada result banate hain.", "Consistency"],
  ["Phone side me rakho, kitab haath me lo. 25 minute sirf apne sapne ke liye.", "Focus"],
  ["Haar tab hoti hai jab aap padhna chhod dete ho, fail hone se nahi.", "Himmat"],
  ["Aaj jitna padhoge, exam hall me utna hi confidence milega.", "Confidence"],
  ["Perfect din ka wait mat karo. Aaj ka din hi sahi din hai.", "Action"],
  ["Roz 1% behtar bano. Saal bhar me tum alag insaan ho.", "Growth"],
  ["Tumhare maa-baap ki umeed aur tumhara sapna, dono aaj ki padhai me hain.", "Prerna"],
  ["Kal ka bahana aaj ki mehnat se chhota hota hai.", "Mehnat"],
  ["Mushkil topic hi tumhe baaki sabse alag banata hai.", "Challenge"],
  ["Revision ka ek ghanta, naye topic ke do ghante barabar hai.", "Revision"],
  ["Thakna theek hai, rukna nahi. Break lo, phir wapas aao.", "Himmat"],
  ["Selection ek din me nahi hota, par uski taiyari roz hoti hai.", "Safar"]
];

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, "0");
const ds = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const hm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtMin = (m) => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
const fmt12 = (t) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`; };
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

export function mountStudy(root, user) {
  const uid = user.uid;
  const col = (n) => collection(db, "users", uid, n);
  const S = { study_goals: [], study_topics: [], study_tasks: [], study_notes: [], study_sessions: [], study_tests: [], study_mocks: [], study_qbank: [], study_joins: [], study_docs: [] };
  let prefs = { morningTime: "06:30", reminders: true };
  let tab = "today", dailyAffair = null, affairLoading = true, openGoal = null, noteQ = "", quiz = null, aiBusy = false, claims = [], giftCfg = {}, teamMocks = [], isTeam = false;
  const qbOpen = new Set();
  const tm = { total: 1500, left: 1500, running: false, endAt: 0, id: null, subject: "General", nextCheckAt: 0, checks: 0 };

  root.innerHTML = `<div class="st-tabs" id="stTabs"></div><div id="stBody"></div>`;
  const body = root.querySelector("#stBody");

  let aiMock = null, pendingFile = null;
  const loadAiMock = () => getDoc(doc(db, "aiMockState", uid)).then((x) => { aiMock = x.exists() ? x.data() : null; queueRender(); }).catch(() => {});

  // ---------- live data ----------
  // ~14 listeners fire at load; re-rendering on each one made the screen flicker and
  // wiped half-typed input. Batch them, and wait while the person is typing.
  let rq = 0;
  const queueRender = () => {
    if (rq) return;
    rq = setTimeout(() => {
      rq = 0;
      const a = document.activeElement;
      if (a && body.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { queueRender(); return; }
      render();
    }, 80);
  };
  Object.keys(S).forEach((n) => onSnapshot(col(n), (snap) => {
    S[n] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    queueRender();
  }, () => {}));
  onSnapshot(doc(db, "users", uid, "study_prefs", "main"), (s) => { if (s.exists()) prefs = { ...prefs, ...s.data() }; queueRender(); }, () => {});
  onSnapshot(doc(db, "dailyAffairs", "latest"), (s) => { dailyAffair = s.exists() ? s.data() : null; affairLoading = false; queueRender(); }, () => { affairLoading = false; queueRender(); });

  const add = (n, data) => addDoc(col(n), { ...data, createdAt: serverTimestamp() });
  const upd = (n, id, data) => updateDoc(doc(db, "users", uid, n, id), data);
  const del = (n, id) => deleteDoc(doc(db, "users", uid, n, id));
  const subjects = () => { const s = new Set(S.study_topics.map((t) => t.subject)); s.add("General"); return [...s]; };
  const goalPct = (g) => { const t = S.study_topics.filter((x) => x.goalId === g.id); return t.length ? Math.round(100 * t.filter((x) => x.status === "done").length / t.length) : 0; };

  // ---------- streak / stats ----------
  const activeDays = () => {
    const s = new Set(S.study_sessions.map((x) => x.date));
    S.study_tasks.filter((t) => t.done).forEach((t) => s.add(t.date));
    return s;
  };
  const streak = () => {
    const a = activeDays(); let n = 0, i = a.has(ds()) ? 0 : 1;
    while (a.has(ds(addDays(-i)))) { n++; i++; }
    return n;
  };
  const minsOn = (date) => sum(S.study_sessions.filter((x) => x.date === date), (x) => x.mins);

  // ---------- notifications / reminders (work while app is open) ----------
  async function notify(title, text) {
    showToast(`${title} ${text}`);
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) reg.showNotification(title, { body: text, icon: ROOT_PATH + "icon-192.png" });
        else new Notification(title, { body: text });
      } catch (e) { /* ignore */ }
    }
  }
  const fired = new Set();
  setInterval(() => {
    const now = hm(), today = ds();
    if (prefs.reminders) {
      S.study_tasks.filter((t) => t.date === today && !t.done && t.time === now && !fired.has(t.id + today)).forEach((t) => {
        fired.add(t.id + today); notify("⏰ Padhai ka time!", `${t.title} (${t.mins || 30} min)`);
      });
      let seen = null; try { seen = localStorage.getItem("stMorning"); } catch (e) { /* ignore */ }
      if (prefs.morningTime === now && seen !== today) {
        try { localStorage.setItem("stMorning", today); } catch (e) { /* ignore */ }
        notify("🌅 Good Morning!", quoteOfDay()[0]);
      }
      if (now === "20:00") {
        let sd = null; try { sd = localStorage.getItem("stDrift"); } catch (e) { /* ignore */ }
        const al = alerts();
        if (al.length && sd !== today) { try { localStorage.setItem("stDrift", today); } catch (e) { /* ignore */ } notify("⚠️ Goal se bhatak rahe ho?", al[0][1]); }
      }
    }
  }, 20000);
  const quoteOfDay = () => QUOTES[Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 864e5) % QUOTES.length];

  // ---------- sheet ----------
  function openSheet(html) {
    closeSheet();
    const o = document.createElement("div");
    o.className = "overlay"; o.id = "stSheet";
    o.innerHTML = `<div class="sheet">${html}</div>`;
    o.addEventListener("click", (e) => { if (e.target === o) closeSheet(); else handle(e); });
    document.body.appendChild(o);
    return o;
  }
  function closeSheet() { openGoal = null; document.getElementById("stSheet")?.remove(); }

  // ---------- views ----------
  function render() {
    const tabs = [
      ["today", "🏠 Mission"], ["affairs", "📰 Current Affairs"],
      ["goals", "🎯 Goals"],
      ["focus", "⏱️ Focus"], ["practice", "🧠 Practice"], ["notes", "📝 Notes"], ["course", "📎 Mera Course"],
      ["tools", "🛠️ Student Tools"], ["progress", "📊 Progress"]
    ];
    root.querySelector("#stTabs").innerHTML = tabs.map(([k,l]) => `<div class="chip ${tab===k?"active":""}" data-act="tab" data-v="${k}">${l}</div>`).join("");
    const views = {today:vToday, affairs:vAffairs, goals:vGoals, focus:vFocus, practice:vPractice, tools:vTools, notes:vNotes, course:vCourse, progress:vProgress};
    body.innerHTML = (views[tab] || vToday)();
    document.dispatchEvent(new CustomEvent("vikka:studytab", { detail: tab }));
    { // Home ke upar dikhne wala goal card (js/offers.js) — nazdeeki upcoming exam wala goal
      const td = ds(), g = S.study_goals.filter((x) => x.targetDate && x.targetDate >= td).sort((a, b) => a.targetDate.localeCompare(b.targetDate))[0] || primary();
      const c = g && g.createdAt;
      document.dispatchEvent(new CustomEvent("vikka:goal", { detail: g ? { title: g.title, exam: g.exam, date: g.targetDate || "", pct: goalPct(g), created: c && c.toMillis ? c.toMillis() : null } : null }));
    }
    if (tab === "focus") tick();
    if (openGoal) { const sh = document.querySelector("#stSheet .sheet"); if (sh) sh.innerHTML = goalSheet(openGoal); }
  }
  function vAffairs() {
    if (affairLoading) return `<div class="card">📰 Aaj ki Current Affairs load ho rahi hai…</div>`;
    if (!dailyAffair) return `<div class="card"><h3>📰 Daily Current Affairs</h3><p class="person-meta">Vikka Team ki aaj ki post abhi publish nahi hui hai.</p></div>`;
    const d = dailyAffair.date || "";
    return `<div class="card"><div class="person-meta">${esc(d)} · Vikka Team</div><h2>${esc(dailyAffair.title || "Daily Current Affairs")}</h2><div style="white-space:pre-wrap;line-height:1.65">${esc(dailyAffair.body || "")}</div>${dailyAffair.source ? `<p class="person-meta">Source: ${esc(dailyAffair.source)}</p>` : ""}</div>`;
  }

  function vToday() {
    const today=ds(), tasks=S.study_tasks.filter(t=>t.date===today).sort((a,b)=>(a.time||"99").localeCompare(b.time||"99"));
    const done=tasks.filter(t=>t.done).length, pct=tasks.length?Math.round(done*100/tasks.length):0;
    const h=new Date().getHours(), greet=h<12?"Good Morning":h<17?"Good Afternoon":"Good Evening";
    const [q,tag]=quoteOfDay();
    return `<div class="st-morning"><div class="hi">${greet}, ${esc(user.displayName||"Student")} 👋</div><div class="q">“${esc(q)}”</div><div class="a">— ${tag}</div></div>
      ${teamBanner()}${giftBanner()}
      <div class="stat-grid"><div class="stat-card"><div class="label">🔥 Study Streak</div><div class="value">${streak()} din</div></div><div class="stat-card"><div class="label">Aaj ka Focus</div><div class="value">${fmtMin(minsOn(today))}</div></div></div>
      <div class="card"><div class="st-row"><div class="st-ring" style="--p:${pct}"><span>${pct}%</span></div><div style="flex:1"><b>Daily Study Mission</b><div class="person-meta">${done}/${tasks.length} missions complete</div></div><button class="btn btn-primary" style="width:auto;padding:10px 14px" data-act="taskAdd">+ Mission</button></div></div>
      <div class="card">${tasks.length?tasks.map(taskRow).join(""):`<div class="empty-state" style="padding:20px"><div class="emoji">🎯</div>Aaj ka mission add karein.</div>`}</div>
      <div class="card"><b>📰 Aaj ki Current Affairs</b><p class="person-meta">Vikka Team ki daily post padhne ke liye Current Affairs tab kholen.</p><button class="btn btn-outline" data-act="tab" data-v="affairs">Current Affairs padhein</button></div>
      <div class="card"><div style="font-weight:700;margin-bottom:8px">⏰ Reminders</div>
        <div class="field"><label>Subah ki motivation ka time</label><input type="time" id="stMorn" value="${prefs.morningTime}"></div>
        <button class="btn btn-outline" data-act="notifOn">🔔 Notifications ON karo</button>
        <div class="person-meta" style="margin-top:8px">Mission ke time par reminder tab aata hai jab app khula ho ya install ho.</div></div>
      <div class="card"><b>🔄 Revision Reminder</b><p class="person-meta">Revision ke liye alag mission banayein aur time set karein, reminder usi schedule ke mutabik aayega.</p><button class="btn btn-outline" data-act="taskAdd">+ Revision Mission</button></div>
      <div class="card"><b>⏱️ Focus Timer</b><p class="person-meta">25 minute focus session shuru karein.</p><button class="btn btn-outline" data-act="tab" data-v="focus">Focus Timer kholen</button></div>`;
  }

  const taskRow = (t) => `<div class="st-task"><button class="st-check ${t.done ? "on" : ""}" data-act="taskDone" data-id="${t.id}">${t.done ? "✓" : ""}</button>
    <div><div class="t ${t.done ? "done" : ""}">${esc(t.title)}</div><div class="m">${t.time ? "🕐 " + fmt12(t.time) + " · " : ""}${t.mins || 30} min · ${esc(t.subject || "General")}</div></div>
    <button class="st-x" data-act="taskDel" data-id="${t.id}">✕</button></div>`;

  function vGoals() {
    const list = S.study_goals.map((g) => {
      const p = goalPct(g), n = S.study_topics.filter((x) => x.goalId === g.id).length;
      return `<div class="card" data-act="goalOpen" data-id="${g.id}"><div class="row"><div><div style="font-weight:700">${esc(g.title)}</div><div class="person-meta">${esc(g.exam)} · ${n} topics${g.targetDate ? " · " + g.targetDate : ""}</div></div><span class="pill pill-green">${p}%</span></div><div class="st-bar" style="margin-top:12px"><i style="width:${p}%"></i></div></div>`;
    }).join("");
    return `<button class="btn btn-primary" data-act="goalAdd" style="margin-bottom:14px">🎯 Naya Goal Set Karo</button>${list || `<div class="empty-state"><div class="emoji">🎯</div>Abhi koi goal nahi.<br>UPSC, IPS, SSC, UPSSSC, Banking, NEET, JEE ya apna Custom goal banao.</div>`}`;
  }

  function goalSheet(id) {
    const g = S.study_goals.find((x) => x.id === id); if (!g) return `<div class="sheet-title">Goal nahi mila</div>`;
    const tp = S.study_topics.filter((x) => x.goalId === id), subs = [...new Set(tp.map((x) => x.subject))];
    const ic = { todo: "", doing: "…", done: "✓" };
    return `<div class="sheet-title">${esc(g.title)} · ${goalPct(g)}%</div>
    ${subs.map((s) => { const a = tp.filter((x) => x.subject === s), d = a.filter((x) => x.status === "done").length; return `<div class="st-sub">${esc(s)} (${d}/${a.length})</div>` + a.map((t) => `<div class="st-topic"><button class="st-check ${t.status === "done" ? "on" : ""}" style="${t.status === "doing" ? "border-color:var(--orange);color:var(--orange)" : ""}" data-act="topic" data-id="${t.id}">${ic[t.status]}</button>${esc(t.name)}${t.status === "doing" ? ' <span class="pill pill-orange">chal raha</span>' : ""}</div>`).join(""); }).join("")}
    <div class="person-meta" style="margin:10px 0">Tap: baaki → chal raha → complete</div>
    <div class="field"><label>Naya topic jodo</label><input id="tpSub" placeholder="Subject (jaise History)"><input id="tpName" placeholder="Topic" style="margin-top:8px"></div>
    <button class="btn btn-primary" data-act="topicAdd" data-id="${id}">+ Topic Add</button>
    <button class="btn btn-outline" style="margin-top:10px;color:var(--red)" data-act="goalDel" data-id="${id}">🗑️ Goal Delete</button>`;
  }

  function vFocus() {
    return `<div class="card"><div class="field"><label>Subject</label><select id="fcSub">${subjects().map((s) => `<option ${s === tm.subject ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
    <div class="chip-group">${[25, 45, 60, 90].map((m) => `<div class="chip ${tm.total === m * 60 ? "active" : ""}" data-act="tmPreset" data-v="${m}">${m} min</div>`).join("")}</div>
    <div class="st-timer" id="fcTime">25:00</div>
    <div class="st-btns"><button class="btn btn-primary" data-act="${tm.running ? "tmPause" : "tmStart"}">${tm.running ? "⏸ Pause" : "▶ Start"}</button><button class="btn btn-outline" data-act="tmSave">✔ Stop & Save</button></div>
    <div class="person-meta" style="margin-top:10px;text-align:center">Screen lock ya app background hone par bhi timer ko pause nahi kiya jayega.</div></div>
    <div class="card"><div style="font-weight:700;margin-bottom:6px">Aaj ke sessions</div>${S.study_sessions.filter((x) => x.date === ds()).map((x) => `<div class="person-row"><div class="person-name">${esc(x.subject)}</div><span class="pill pill-green">${fmtMin(x.mins)}</span></div>`).join("") || '<div class="person-meta">Abhi koi session nahi.</div>'}</div>`;
  }
  function tick() {
    const el = document.getElementById("fcTime");
    if (el) el.textContent = `${pad(Math.floor(tm.left / 60))}:${pad(tm.left % 60)}`;
  }
  function tmStop() { clearInterval(tm.id); tm.running = false; }
  async function tmLog(mins) {
    if (mins < 1) return showToast("1 minute se kam — save nahi hua.");
    await add("study_sessions", { date: ds(), mins, subject: tm.subject });
    showToast(`✅ ${fmtMin(mins)} padhai save ho gayi!`);
  }

  function vNotes() {
    return `<button class="btn btn-primary" data-act="noteAdd" style="margin-bottom:12px">📝 Naya Note</button>
    <div class="field"><input id="noteSearch" placeholder="🔍 Notes me dhundo…" value="${esc(noteQ)}"></div><div class="card" id="nList">${notesList()}</div>`;
  }
  function notesList() {
    const q = noteQ.toLowerCase();
    const l = S.study_notes.filter((n) => !q || (n.title + n.body + n.subject).toLowerCase().includes(q)).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    return l.map((n) => `<div class="st-note" data-act="noteEdit" data-id="${n.id}"><div class="row"><div style="font-weight:600">${n.pinned ? "📌 " : ""}${esc(n.title)}</div><span class="pill pill-gray">${esc(n.subject || "General")}</span></div><div class="b">${esc(n.body)}</div></div>`).join("") || `<div class="empty-state" style="padding:24px"><div class="emoji">📝</div>Koi note nahi mila.</div>`;
  }

  // ---------- Mera Course / Coaching: syllabus, time-table, notes upload ----------
  const DOC_KINDS = ["Syllabus", "Time-table", "Notes / Material", "Fees receipt", "Test series", "Other"];
  const docRow = (d) => `<div class="person-row"><div style="min-width:0"><div class="person-name" style="word-break:break-word">${esc(d.name)}</div><div class="person-meta">${d.course ? esc(d.course) + " · " : ""}${esc(d.kind || "Other")} · ${fmtSize(d.size || 0)}</div></div><div style="display:flex;gap:4px;align-items:center"><button class="btn-text" data-act="docOpen" data-id="${d.id}">Kholo</button><button class="st-x" data-act="docDel" data-id="${d.id}">✕</button></div></div>`;
  function vCourse() {
    const docs = [...S.study_docs].sort((a, b) => (b.ts || 0) - (a.ts || 0)), full = docs.length >= DOC_MAX_FILES;
    return `<div class="card"><div style="font-weight:800;font-size:1.05rem">📎 Mera Course / Coaching</div>
      <div class="person-meta" style="margin:5px 0 12px">Jo course ya coaching kar rahe ho, uska syllabus, time-table, notes ya receipt yahan rakho. Sirf aap dekh sakte ho.</div>
      <div class="field"><label>Coaching / Course ka naam</label><input id="dcName" maxlength="80" placeholder="e.g. Vikka Classes — SSC Batch"></div>
      <div class="field"><label>Ye file kya hai?</label><select id="dcKind">${DOC_KINDS.map((k) => `<option>${esc(k)}</option>`).join("")}</select></div>
      <div class="field"><label>File chuno (PDF, photo, Word, PPT, Excel — max ${DOC_MAX_MB} MB)</label><input type="file" id="dcFile" accept="${DOC_ACCEPT}"></div>
      <button class="btn btn-primary" data-act="docUpload" ${full ? "disabled" : ""}>⬆ Upload karo</button>
      <div class="person-meta" id="dcMsg" style="margin-top:8px">${full ? `Maximum ${DOC_MAX_FILES} files. Pehle koi purani file delete karo.` : pendingFile ? `Chuni hui: ${esc(pendingFile.name)} (${fmtSize(pendingFile.size)})` : `${docs.length}/${DOC_MAX_FILES} files`}</div></div>
    <div class="card">${docs.map(docRow).join("") || '<div class="empty-state" style="padding:20px"><div class="emoji">📎</div>Abhi koi file nahi.</div>'}</div>`;
  }
  async function docUpload() {
    const f = pendingFile || (root.querySelector("#dcFile") || {}).files?.[0];
    if (!f) return showToast("Pehle file chuno.");
    if (S.study_docs.length >= DOC_MAX_FILES) return showToast(`Maximum ${DOC_MAX_FILES} files.`);
    const course = ((root.querySelector("#dcName") || {}).value || "").trim().slice(0, 80), kind = (root.querySelector("#dcKind") || {}).value || "Other";
    showToast("Upload ho rahi hai…");
    try {
      const rec = await uploadStudyDoc(uid, f);
      await add("study_docs", { ...rec, course, kind, ts: Date.now() });
      pendingFile = null; showToast("File save ho gayi ✅");
    } catch (e) { showToast(e.message || "Upload nahi ho paya."); }
  }

  function vTools() {
    return `<div class="card"><div style="font-weight:800;font-size:1.05rem">🧰 Vikka Tools</div><div class="person-meta" style="margin:5px 0 12px">PDF, photo aur exam preparation ke useful tools. Files browser me process hoti hain; server par upload nahi hoti.</div>
      <div class="st-tool-grid">
        <a class="st-tool" href="${ROOT_PATH}tools/index.html#pdf"><span>📄</span><b>PDF Tools</b><small>Merge, Split, Image to PDF</small></a>
        <a class="st-tool" href="${ROOT_PATH}tools/index.html#image"><span>🖼️</span><b>Image Resize</b><small>Resize, compress, JPG / PNG</small></a>
        <a class="st-tool" href="${ROOT_PATH}tools/index.html#exam"><span>🪪</span><b>Exam Photo</b><small>Photo / signature KB dropdown</small></a>
        <a class="st-tool" href="${ROOT_PATH}tools/index.html#strip"><span>🏷️</span><b>Photo + Name/Date</b><small>Form wali strip photo</small></a>
        <a class="st-tool" href="${ROOT_PATH}tools/index.html#calculators"><span>🧮</span><b>Calculators</b><small>Percentage, age, marks, CGPA</small></a>
      </div>
      <div class="person-meta" style="margin-top:12px">Privacy: selected files aapke device par hi process hoti hain. PDF merge/split ke liye pehli baar internet connection par library load ho sakti hai.</div>
    </div>`;
  }

  function vProgress() {
    const days = [...Array(7)].map((_, i) => { const d = addDays(i - 6); return { d: ds(d), l: "SMTWTFS"[d.getDay()], m: minsOn(ds(d)) }; });
    const max = Math.max(60, ...days.map((x) => x.m)), tw = sum(days, (x) => x.m);
    const lw = sum([...Array(7)].map((_, i) => ds(addDays(i - 13))), (d) => minsOn(d));
    const diff = tw - lw, tasks7 = S.study_tasks.filter((t) => t.date >= days[0].d && t.date <= days[6].d), td = tasks7.filter((t) => t.done).length;
    const bySub = {}; S.study_sessions.forEach((x) => bySub[x.subject] = (bySub[x.subject] || 0) + x.mins);
    const tests = [...S.study_tests].sort((a, b) => a.date.localeCompare(b.date)), pc = (t) => Math.round(100 * t.score / t.total);
    return `<div class="stat-grid"><div class="stat-card"><div class="label">Is hafte</div><div class="value">${fmtMin(tw)}</div></div>
      <div class="stat-card"><div class="label">Pichhle hafte se</div><div class="value ${diff >= 0 ? "st-delta-up" : "st-delta-down"}">${diff >= 0 ? "▲" : "▼"} ${fmtMin(Math.abs(diff))}</div></div>
      <div class="stat-card"><div class="label">Tasks (7 din)</div><div class="value">${td}/${tasks7.length}</div></div>
      <div class="stat-card"><div class="label">🔥 Streak</div><div class="value">${streak()} din</div></div></div>
    ${planCard()}${levelCard()}${giftCard()}
    <div class="card"><div style="font-weight:700">Pichhle 7 din (padhai)</div><div class="st-bars">${days.map((x) => `<div><span>${x.m ? fmtMin(x.m) : ""}</span><b style="height:${Math.round(100 * x.m / max)}%"></b>${x.l}</div>`).join("")}</div></div>
    <div class="section-title" style="margin-top:6px">🎯 Goal progress</div><div class="card">${S.study_goals.map((g) => `<div style="margin:6px 0 14px"><div class="row"><b style="font-size:.9rem">${esc(g.title)}</b><span class="pill pill-green">${goalPct(g)}%</span></div><div class="st-bar" style="margin-top:8px"><i style="width:${goalPct(g)}%"></i></div></div>`).join("") || '<div class="person-meta">Goal set karo to yahan progress dikhega.</div>'}</div>
    <div class="section-title">📚 Subject-wise time</div><div class="card">${Object.entries(bySub).sort((a, b) => b[1] - a[1]).map(([s, m]) => `<div class="person-row"><div class="person-name">${esc(s)}</div><span class="pill pill-gray">${fmtMin(m)}</span></div>`).join("") || '<div class="person-meta">Focus timer chalao, time yahan judega.</div>'}</div>
    <div class="row section-title"><span>📊 Mock Tests</span><button class="btn-text" data-act="testAdd">+ Score jodo</button></div>
    <div class="card">${tests.map((t, i) => { const dl = i ? pc(t) - pc(tests[i - 1]) : null; return `<div class="person-row"><div><div class="person-name">${esc(t.name)}</div><div class="person-meta">${t.date} · ${t.score}/${t.total}</div></div><div><span class="pill pill-green">${pc(t)}%</span>${dl === null ? "" : ` <span class="${dl >= 0 ? "st-delta-up" : "st-delta-down"}">${dl >= 0 ? "▲" : "▼"}${Math.abs(dl)}</span>`}</div></div>`; }).reverse().join("") || '<div class="person-meta">Mock test ka score likho, improvement dikhega.</div>'}</div>`;
  }

  // ---------- pro: focus score, drift alerts, levels, weekly challenge ----------
  const wk = (s) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ds(d); };
  const primary = () => S.study_goals.filter((x) => x.targetDate).sort((a, b) => a.targetDate.localeCompare(b.targetDate))[0] || S.study_goals[0];
  function weekStats() {
    const by = {}; S.study_tasks.forEach((t) => { const k = wk(t.date); (by[k] = by[k] || { n: 0, d: 0 }).n++; if (t.done) by[k].d++; });
    const cur = by[wk(ds())] || { n: 0, d: 0 };
    const champs = Object.entries(by).filter(([k, x]) => k < wk(ds()) && x.n >= 5 && x.d / x.n >= 0.8).length;
    const list = Object.entries(by).filter(([, x]) => x.n >= 5 && x.d / x.n >= 0.8).map(([k, x]) => ({ k, n: x.n, d: x.d })).sort((a, b) => b.k.localeCompare(a.k));
    return { cur, champs, list };
  }
  function xpInfo() {
    const xp = Math.round(sum(S.study_sessions, (x) => x.mins) / 10 + S.study_tasks.filter((t) => t.done).length * 5 + S.study_topics.filter((t) => t.status === "done").length * 10 + S.study_tests.length * 20 + weekStats().champs * 100);
    const L = Math.floor(Math.sqrt(xp / 40)) + 1, lo = 40 * (L - 1) ** 2, hi = 40 * L ** 2;
    return { xp, L, next: hi - xp, pct: Math.round(100 * (xp - lo) / (hi - lo)), title: ["Beginner", "Aspirant", "Learner", "Warrior", "Achiever", "Scholar", "Topper", "Officer", "Legend"][Math.min(L - 1, 8)] };
  }
  function focus() {
    if (!S.study_goals.length && !S.study_tasks.length && !S.study_sessions.length) return null;
    const from = ds(addDays(-6)), t7 = S.study_tasks.filter((t) => t.date >= from && t.date <= ds());
    const tr = t7.length ? t7.filter((t) => t.done).length / t7.length : 0;
    const g = primary(), tgt = (g && g.dailyHours ? g.dailyHours * 60 : 120) * 7;
    const mins = sum([...Array(7)].map((_, i) => ds(addDays(-i))), (d) => minsOn(d));
    const act = activeDays(), days = [...Array(7)].filter((_, i) => act.has(ds(addDays(-i)))).length;
    const score = Math.round(40 * tr + 40 * Math.min(1, mins / tgt) + 20 * days / 7);
    return { score, label: score >= 70 ? "✅ Track par ho, aise hi chalte raho" : score >= 40 ? "⚠️ Thoda bhatak rahe ho, focus badhao" : "🚨 Goal se bhatak gaye — aaj se wapas track par aao", color: score >= 70 ? "var(--green)" : score >= 40 ? "var(--orange)" : "var(--red)" };
  }
  // AI mock: goal set hone ke 7 din baad, phir har 7 din me ek (server bhi yahi rule lagata hai).
  const MOCK_GAP = 7;
  function mockInfo() {
    const dayOf = (c) => ds(new Date(c && c.toMillis ? c.toMillis() : c && c.seconds ? c.seconds * 1000 : Date.now()));
    const cands = S.study_mocks.map((m) => m.date);
    if (aiMock && aiMock.lastMockAt) cands.push(dayOf(aiMock.lastMockAt));
    const last = cands.sort().pop() || null;
    const goalDay = S.study_goals.length ? S.study_goals.map((g) => dayOf(g.createdAt)).sort()[0] : null;
    const anchor = last || goalDay;
    if (!anchor) return { last: null, days: 0, due: false, left: MOCK_GAP };
    const days = Math.floor((new Date(ds()) - new Date(anchor)) / 864e5);
    return { last, days, due: days >= MOCK_GAP, left: Math.max(0, MOCK_GAP - days) };
  }
  function alerts() {
    const a = [], today = ds(), g = primary(), now = new Date();
    if (g && g.dailyHours && now.getHours() >= 15 && minsOn(today) < g.dailyHours * 60 * 0.4) a.push(["red", `Aaj sirf ${fmtMin(minsOn(today))} padhai hui, target ${g.dailyHours}h hai. Abhi Focus timer chalao.`]);
    const over = S.study_tasks.filter((t) => t.date < today && !t.done).length;
    if (over >= 3) a.push(["orange", `${over} purane tasks chhoot gaye. Aaj unhe nipta lo ya naye din par daalo.`]);
    const last = [...activeDays()].sort().pop();
    if (last) { const gap = Math.floor((new Date(today) - new Date(last)) / 864e5); if (gap >= 2) a.push(["red", `${gap} din se koi padhai record nahi hui. Sirf 25 min ka session karke streak wapas shuru karo.`]); }
    if (g && g.targetDate) {
      const left = Math.ceil((new Date(g.targetDate) - new Date(today)) / 864e5), tp = S.study_topics.filter((t) => t.goalId === g.id), rem = tp.filter((t) => t.status !== "done").length;
      const recent = tp.filter((t) => t.doneAt && t.doneAt > Date.now() - 14 * 864e5).length / 14, need = left > 0 ? rem / left : 0;
      if (rem && need > 0.3 && recent < need * 0.6) a.push(["orange", `Syllabus pace slow hai: roz ~${need.toFixed(1)} topic chahiye, abhi ~${recent.toFixed(1)} ho raha hai.`]);
    }
    const from = ds(addDays(-13)), rs = S.study_sessions.filter((x) => x.date >= from), tot = sum(rs, (x) => x.mins), by = {};
    rs.forEach((x) => by[x.subject] = (by[x.subject] || 0) + x.mins);
    const top = Object.entries(by).sort((x, y) => y[1] - x[1])[0];
    if (tot >= 120 && top && top[1] / tot > 0.7 && subjects().length > 3) a.push(["orange", `Zyada time sirf "${top[0]}" par ja raha hai. Baaki subjects ko bhi time do.`]);
    const wt = weakPlanTopics();
    if (wt.length) a.push(["orange", `🧭 Kamzor topics mile: ${wt.slice(0, 2).map((x) => x.t).join(", ")}. Progress tab me padhai ka plan dekho.`]);
    const mi = mockInfo();
    if (mi.due) a.push(["orange", "🧠 Aapka 7-din ka AI mock test ready hai — Practice tab me do."]);
    return a;
  }
  const alertsHtml = () => alerts().map(([l, t]) => `<div class="st-alert ${l}">${l === "red" ? "🚨" : "⚠️"} ${esc(t)}</div>`).join("");
  function focusCard() {
    const f = focus(); if (!f) return "";
    return `<div class="card"><div class="row"><div style="font-weight:700">🎯 Focus Score (7 din)</div><span class="pill pill-gray">${f.score}/100</span></div><div class="st-bar" style="margin:10px 0 8px"><i style="width:${f.score}%;background:${f.color}"></i></div><div class="person-meta" style="color:${f.color};font-weight:600">${f.label}</div></div>`;
  }
  function levelCard() {
    const x = xpInfo(), w = weekStats(), c = w.cur, p = c.n ? Math.round(100 * c.d / c.n) : 0;
    return `<div class="card"><div class="row"><div><div style="font-weight:700">⚡ Level ${x.L} · ${x.title}</div><div class="person-meta">${x.xp} XP · agle level me ${x.next} XP</div></div><span class="pill pill-orange">⭐ ${w.champs} Weekly</span></div>
    <div class="st-bar" style="margin:10px 0"><i style="width:${x.pct}%;background:var(--orange)"></i></div>
    <div class="person-meta"><b>Weekly Challenge:</b> ${c.n < 5 ? "Is hafte kam se kam 5 tasks plan karo" : `80% tasks complete karo → ⭐ Champion badge (${c.d}/${c.n}, ${p}%)`}</div>
    ${c.n >= 5 ? `<div class="st-bar" style="margin-top:8px"><i style="width:${Math.min(100, Math.round(p / 0.8))}%;background:${p >= 80 ? "var(--green)" : "var(--blue)"}"></i></div>` : ""}</div>`;
  }
  // ---------- practice: AI mock tests, previous-year-style papers, question bank ----------
  const oneQ = (x) => `<div class="st-note"><div class="row"><div style="font-weight:600;font-size:.9rem">${esc(x.q)}</div><button class="st-x" data-act="qbDel" data-id="${x.id}">✕</button></div>
    <div class="person-meta">${x.year ? x.year + " · " : ""}${esc(x.subject || "General")}${x.wrong ? " · ❌ galti" : ""}</div>
    ${x.options && x.options.length ? `<div class="b" style="max-height:none">${x.options.map((o, i) => `${"ABCD"[i]}. ${esc(o)}`).join("\n")}</div>` : ""}
    ${qbOpen.has(x.id) ? `<div class="card" style="background:var(--green-bg);margin:8px 0 0;box-shadow:none"><b>Answer:</b> ${esc(x.answerText || "")}${x.explanation ? `<div class="person-meta">${esc(x.explanation)}</div>` : ""}</div>` : `<button class="btn-text" data-act="qbShow" data-id="${x.id}">Answer dikhao</button>`}</div>`;

  function vPractice() {
    if (aiBusy) return `<div class="card empty-state"><div class="emoji">🤖</div>AI aapke liye sawal bana raha hai…<br>10-30 second lagte hain.</div>`;
    if (quiz) return quiz.done ? vResult() : vQuestion();
    const gs = S.study_goals, mi = mockInfo();
    if (!gs.length) return teamHead() + `<div class="empty-state"><div class="emoji">🧠</div>Pehle 🎯 Goals me apna exam goal set karo. Phir yahan mock test aur practice milega.</div>`;
    const subs = subjects().filter((s) => s !== "General"), qb = [...S.study_qbank].sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return teamHead() + `<div class="card"><div class="row"><div><div style="font-weight:700">🧠 7-Din AI Mock Test</div><div class="person-meta">${mi.last ? `Last: ${mi.last} (${mi.days} din pehle)` : `Goal set hue ${mi.days} din ho gaye`}</div></div><span class="pill ${mi.due ? "pill-green" : "pill-gray"}">${mi.due ? "Ready ✅" : mi.left + " din baaki"}</span></div>
      ${mi.due ? `<div class="field" style="margin-top:12px"><label>Goal</label><select id="pcGoal">${gs.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join("")}</select></div>
      <button class="btn btn-primary" data-act="mockStart">🚀 Mock Test Shuru (15 sawal)</button>
      <div class="person-meta" style="margin-top:8px">Sawal aapke chal rahe / complete topics se AI banata hai. Agla mock 7 din baad.</div>`
      : `<div class="st-bar" style="margin:12px 0 8px"><i style="width:${Math.round(100 * (MOCK_GAP - mi.left) / MOCK_GAP)}%"></i></div><div class="person-meta">🔒 Goal set karke 7 din padhai karo, tab AI mock test khulega. Uske baad har 7 din me ek. Abhi <b>${mi.left} din</b> baaki.</div>`}</div>
    <div class="card"><div style="font-weight:700;margin-bottom:10px">📄 Previous Year Style Practice</div>
      <div class="field"><label>Saal</label><select id="pcYear">${[...Array(11)].map((_, i) => `<option>${2025 - i}</option>`).join("")}</select></div>
      <div class="field"><label>Subject</label><select id="pcSub"><option>Mixed</option>${subs.map((s) => `<option>${esc(s)}</option>`).join("")}</select></div>
      <button class="btn btn-outline" data-act="pyqStart">📄 10 Sawal Banao</button>
      <div class="person-meta" style="margin-top:8px">AI us saal ke pattern aur level par practice sawal banata hai. Ye asli paper ki copy nahi hain. Asli PYQ official site se lekar neeche "Apna sawal" me jodo.</div></div>
    ${syllabusCard()}
    <div class="row section-title"><span>📒 Question Bank (${qb.length})</span><button class="btn-text" data-act="qbAdd">+ Apna sawal</button></div>
    <div class="card">${qb.map(oneQ).join("") || '<div class="person-meta">Galat jawab aur aapke jode hue PYQ yahan save hote hain, revision ke liye.</div>'}</div>`;
  }
  function vQuestion() {
    const q = quiz.qs[quiz.i], n = quiz.qs.length, sel = quiz.ans[quiz.i];
    return `<div class="card"><div class="row"><b style="font-size:.9rem">${esc(quiz.title)}</b><span>${quiz.endAt ? '<span class="pill pill-red" id="qLeft">--:--</span> ' : ""}<span class="pill pill-gray">${quiz.i + 1}/${n}</span></span></div><div class="st-bar" style="margin:10px 0"><i style="width:${Math.round(100 * (quiz.i + 1) / n)}%"></i></div>
      <div style="font-weight:600;line-height:1.5;margin:12px 0">${esc(q.q)}</div>
      ${q.options.map((o, i) => `<button class="st-opt ${sel === i ? "on" : ""}" data-act="qAns" data-v="${i}">${"ABCD"[i]}. ${esc(o)}</button>`).join("")}
      <div class="st-btns">${quiz.i > 0 ? `<button class="btn btn-outline" data-act="qNav" data-v="-1">← Peeche</button>` : ""}${quiz.i < n - 1 ? `<button class="btn btn-primary" data-act="qNav" data-v="1">Aage →</button>` : `<button class="btn btn-primary" data-act="qSubmit">✔ Submit</button>`}</div>
      <button class="btn-text" style="margin-top:8px" data-act="qExit">Test chhodo</button></div>`;
  }
  function vResult() {
    const n = quiz.qs.length, p = Math.round(100 * quiz.score / n), wrong = quiz.qs.map((q, i) => ({ q, i })).filter((x) => quiz.ans[x.i] !== x.q.answer);
    const weak = [...new Set(wrong.map((x) => x.q.topic).filter(Boolean))];
    return `<div class="card" style="text-align:center"><div class="st-ring" style="--p:${p};margin:0 auto 10px"><span>${p}%</span></div><div style="font-weight:700">${quiz.score}/${n} sahi</div>
      <div class="person-meta">${p >= 75 ? "Zabardast! 🔥" : p >= 50 ? "Achha hai, galtiyan sudharo 💪" : "Koi baat nahi, galtiyon se hi seekhte hain. Revision karo 📚"}</div>
      ${weak.length ? `<div class="person-meta" style="margin-top:8px">Kamzor topics: <b>${weak.map(esc).join(", ")}</b></div>` : ""}
      ${wrong.length ? '<div class="person-meta">Galat sawal Question Bank me save ho gaye.</div>' : ""}</div>
    ${wrong.map(({ q, i }) => `<div class="card"><div style="font-weight:600;font-size:.9rem;line-height:1.45">${esc(q.q)}</div><div class="person-meta" style="margin-top:6px">Aapka: <b>${quiz.ans[i] == null ? "—" : "ABCD"[quiz.ans[i]] + ". " + esc(q.options[quiz.ans[i]])}</b></div><div class="person-meta">Sahi: <b style="color:var(--green)">${"ABCD"[q.answer]}. ${esc(q.options[q.answer])}</b></div>${q.explanation ? `<div class="person-meta" style="margin-top:4px">${esc(q.explanation)}</div>` : ""}</div>`).join("")}
    <button class="btn btn-primary" data-act="qDone">Practice par wapas</button>`;
  }
  const aiErr = (e) => {
    const c = e && e.code, m = String((e && e.message) || "");
    console.warn("AI error:", c, m);
    if (m.includes("MOCK_NOT_YET")) return `AI mock test ${m.split(":")[1] || ""} din baad milega (har 7 din me ek).`;
    if (m.includes("NO_GOAL")) return "Pehle Goals me apna goal set karo.";
    if (c === "functions/resource-exhausted") return m.includes("GLOBAL") ? "Aaj AI ki sabki limit poori ho gayi. Kal phir try karo." : "Aaj ki aapki AI limit khatam (roz 3). Kal phir try karo.";
    if (m.includes("AI_KEY_INVALID")) return "AI ki key galat ya missing hai. Vikka Team ko batao.";
    if (m.includes("AI_NO_CREDIT")) return "AI ka credit khatam hai. Vikka Team ko batao.";
    if (c === "functions/not-found") return "AI function deploy nahi hui. Vikka Team ko batao.";
    if (c === "functions/unauthenticated") return "Dobara login karo.";
    if (c === "functions/deadline-exceeded") return "AI ne bahut der laga di. Dobara try karo.";
    return "AI abhi busy hai, thodi der baad try karo. (" + String(c || "error").replace("functions/", "") + ")";
  };
  async function gen(payload, kind, title, meta) {
    if (aiBusy) return; aiBusy = true; render();
    try {
      quiz = { kind, title, qs: (await askAI(payload)).questions, ans: [], i: 0, done: false, meta };
      if (kind === "mock") loadAiMock();
    } catch (e) { showToast(aiErr(e)); }
    aiBusy = false; render();
  }
  async function startMock() {
    if (!mockInfo().due) return showToast(`AI mock test ${mockInfo().left} din baad milega (har 7 din me ek).`);
    const g = S.study_goals.find((x) => x.id === v("pcGoal")); if (!g) return;
    let tp = S.study_topics.filter((t) => t.goalId === g.id && t.status !== "todo");
    if (tp.length < 3) tp = S.study_topics.filter((t) => t.goalId === g.id);
    if (!tp.length) return showToast("Pehle goal me topics jodo.");
    await gen({ mode: "mock", exam: g.exam, topics: tp.slice(0, 40).map((t) => `${t.subject}: ${t.name}`), count: 15 }, "mock", `Mock Test · ${g.title}`, { goalId: g.id });
  }
  async function startPYQ() {
    const g = S.study_goals.find((x) => x.id === v("pcGoal")) || primary(), year = Number(v("pcYear")), sub = v("pcSub");
    await gen({ mode: "pyq", exam: g.exam, year, subject: sub === "Mixed" ? "" : sub, count: 10 }, "pyq", `${g.exam} ${year} Style · ${sub}`, { goalId: g.id, year, subject: sub });
  }
  async function submitQuiz(force) {
    if (!quiz || quiz.done) return;
    const un = quiz.qs.filter((_, i) => quiz.ans[i] == null).length;
    if (!force && un && !confirm(`${un} sawal chhoote hain. Submit karein?`)) return;
    const wrong = quiz.qs.filter((q, i) => quiz.ans[i] !== q.answer), sc = quiz.qs.length - wrong.length, b = writeBatch(db), today = ds();
    wrong.forEach((q) => b.set(doc(col("study_qbank")), { q: q.q, options: q.options, answerText: `${"ABCD"[q.answer]}. ${q.options[q.answer]}`, explanation: q.explanation || "", subject: q.topic || quiz.meta.subject || "General", year: quiz.meta.year || null, wrong: true, ts: Date.now(), createdAt: serverTimestamp() }));
    const topics = statsOf(quiz.qs, quiz.ans);
    b.set(doc(col("study_tests")), { name: quiz.title, score: sc, total: quiz.qs.length, date: today, topics, createdAt: serverTimestamp() });
    if (quiz.kind === "team") {
      b.set(doc(db, "teamMocks", quiz.meta.mockId, "results", uid), { uid, name: user.displayName || "", score: sc, total: quiz.qs.length, topics, createdAt: serverTimestamp() });
      b.set(doc(db, "users", uid, "study_joins", quiz.meta.mockId), { submitted: true, score: sc, total: quiz.qs.length }, { merge: true });
    }
    if (quiz.kind === "mock") b.set(doc(col("study_mocks")), { goalId: quiz.meta.goalId, score: sc, total: quiz.qs.length, date: today, createdAt: serverTimestamp() });
    await b.commit(); clearInterval(qTimer); quiz.done = true; quiz.score = sc; render();
  }
  function qbForm() {
    const o = openSheet(`<div class="sheet-title">📒 Apna Sawal (PYQ)</div>
      <div class="field"><label>Saal (optional)</label><input type="number" id="qbYear" placeholder="2023"></div>
      <div class="field"><label>Subject</label><select id="qbSub">${opts(subjects())}</select></div>
      <div class="field"><label>Question</label><textarea id="qbQ" rows="4"></textarea></div>
      <div class="field"><label>Answer / Explanation</label><textarea id="qbA" rows="3"></textarea></div>
      <button class="btn btn-primary" id="qbSave">Save</button>`);
    o.querySelector("#qbSave").onclick = busy(async () => {
      if (!v("qbQ") || !v("qbA")) return showToast("Question aur answer dono likho.");
      await add("study_qbank", { q: v("qbQ"), answerText: v("qbA"), subject: v("qbSub"), year: Number(v("qbYear")) || null, wrong: false, ts: Date.now() });
      closeSheet(); showToast("Question Bank me save ho gaya");
    });
  }

  // ---------- 🎁 team gifts (Weekly Champion → claim; gift decided by the team) ----------
  function giftBanner() {
    const n = weekStats().list.filter((w) => !claims.some((c) => c.week === w.k)).length;
    return n ? `<div class="st-alert green">🎁 ${n} gift unlock hai! Progress tab me ${TEAM} Team se claim karo.</div>` : "";
  }
  function giftCard() {
    const ws = weekStats().list;
    return `<div class="card"><div style="font-weight:700">🎁 ${TEAM} Team Gift</div>
    <div class="person-meta" style="margin:6px 0 10px">Har ⭐ Weekly Champion hafte par ${TEAM} Team ki taraf se gift milta hai. Kaunsa gift milega, ye ${TEAM} Team decide karegi.${giftCfg.message ? ` <b>${esc(giftCfg.message)}</b>` : ""}</div>
    ${ws.map((w) => { const c = claims.find((x) => x.week === w.k); return `<div class="person-row"><div><div class="person-name">Hafta ${w.k}</div><div class="person-meta">${w.d}/${w.n} tasks complete</div></div>${c ? `<span class="pill ${c.status === "sent" ? "pill-green" : "pill-orange"}">${c.giftNote ? esc(c.giftNote) : c.status === "sent" ? "Gift bhej diya ✅" : "Request bheji ⏳"}</span>` : `<button class="btn btn-primary" style="width:auto;padding:8px 14px" data-act="giftClaim" data-v="${w.k}">🎁 Claim</button>`}</div>`; }).join("") || '<div class="person-meta">Ek hafte me 5+ tasks plan karke 80% complete karo — gift unlock ho jayega.</div>'}</div>`;
  }

  // ---------- 📘 Syllabus (course / coaching ka syllabus; upload "Mera Course" tab se hota hai) ----------
  function syllabusCard() {
    const sy = S.study_docs.filter((d) => d.kind === "Syllabus").sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return `<div class="row section-title"><span>📘 Mera Syllabus (${sy.length})</span></div>
    <div class="card"><button class="btn btn-primary" data-act="syllabusAdd">⬆️ Syllabus upload</button>
      <div class="person-meta" style="margin:8px 0 6px">Apni coaching / course ka syllabus (PDF ya photo) yahan rakho. Sirf aap dekh sakte ho.</div>
      ${sy.map(docRow).join("") || '<div class="person-meta">Abhi syllabus upload nahi kiya.</div>'}</div>`;
  }

  // ---------- 🏆 team mock tests (created by the team, students Join + attempt) ----------
  const fmtDT = (ms) => new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
  const mockState = (m) => { const n = Date.now(); return n < m.opensAt ? "soon" : n <= m.closesAt ? "live" : "closed"; };
  const myJoin = (id) => S.study_joins.find((j) => j.id === id);
  const mockVisible = (m) => m.exam === "All" || !S.study_goals.length || S.study_goals.some((g) => g.exam === m.exam);
  let qTimer = null;
  function announceNew() {
    let seen = []; try { seen = JSON.parse(localStorage.getItem("stSeenMocks") || "[]"); } catch (e) { /* ignore */ }
    const fresh = teamMocks.filter((m) => mockVisible(m) && mockState(m) !== "closed" && !seen.includes(m.id));
    if (!fresh.length) return;
    try { localStorage.setItem("stSeenMocks", JSON.stringify([...seen, ...fresh.map((m) => m.id)].slice(-50))); } catch (e) { /* ignore */ }
    notify(`🏆 Naya ${TEAM} Mock Test!`, fresh[0].title);
  }
  function startQTimer() {
    clearInterval(qTimer);
    qTimer = setInterval(() => {
      if (!quiz || quiz.done || !quiz.endAt) { clearInterval(qTimer); return; }
      const l = Math.max(0, Math.ceil((quiz.endAt - Date.now()) / 1000)), el = document.getElementById("qLeft");
      if (el) el.textContent = `${pad(Math.floor(l / 60))}:${pad(l % 60)}`;
      if (l === 0) { clearInterval(qTimer); showToast("⏰ Time khatam! Test submit ho raha hai."); submitQuiz(true).catch(() => showToast("Submit nahi ho paya. Net check karo.")); }
    }, 1000);
  }
  function teamMockCard(m) {
    const st = mockState(m), j = myJoin(m.id);
    const pill = st === "live" ? '<span class="pill pill-green">LIVE</span>' : st === "soon" ? '<span class="pill pill-orange">Jaldi</span>' : '<span class="pill pill-gray">Band</span>';
    const act = j && j.submitted ? `<div class="person-meta">✅ Aapka score: <b>${j.score}/${j.total}</b></div>`
      : st === "closed" ? '<div class="person-meta">Ye mock band ho gaya.</div>'
      : !j ? `<button class="btn btn-primary" data-act="joinMock" data-id="${m.id}">🙋 Join Karo</button>`
      : st === "live" ? `<button class="btn btn-primary" data-act="startTeamMock" data-id="${m.id}">▶ Test Shuru Karo (${m.durationMin} min)</button>`
      : `<div class="person-meta">✅ Join ho gaye. ${fmtDT(m.opensAt)} par test khulega.</div>`;
    return `<div class="card"><div class="row"><div><div style="font-weight:700">🏆 ${esc(m.title)}</div><div class="person-meta">${esc(m.exam)} · ${m.durationMin} min · ${fmtDT(m.opensAt)} – ${fmtDT(m.closesAt)}</div></div>${pill}</div>
      <div class="person-meta" style="margin:10px 0">👥 <b>${m.joinCount || 0}</b> students ne join kiya${m.submitCount ? ` · ${m.submitCount} ne test diya` : ""}</div>${act}</div>`;
  }
  const teamBanner = () => { const m = teamMocks.find((x) => mockVisible(x) && mockState(x) !== "closed" && !(myJoin(x.id) || {}).submitted); return m ? `<div class="st-alert green">🏆 ${TEAM} Mock: ${esc(m.title)} — 👥 ${m.joinCount || 0} students ne join kiya. Practice tab me ${myJoin(m.id) ? "test do" : "Join karo"}.</div>` : ""; };
  function teamTools() {
    if (!isTeam) return "";
    return `<div class="card"><div class="row"><b>🛠️ ${TEAM} Team Tools</b><button class="btn-text" data-act="teamNew">➕ Naya Mock</button></div>${teamMocks.map((m) => {
      const wk = Object.values(m.agg || {}).filter((x) => x.n >= 5 && x.c / x.n < 0.5).sort((a, b) => a.c / a.n - b.c / b.n).slice(0, 4).map((x) => `${esc(x.t)} (${Math.round(100 * x.c / x.n)}%)`).join(", ");
      return `<div class="st-note"><div class="row"><div style="font-weight:600">${esc(m.title)}</div><button class="st-x" data-act="teamDel" data-id="${m.id}">✕</button></div><div class="person-meta">👥 ${m.joinCount || 0} join · ${m.submitCount || 0} ne diya · ${mockState(m)}</div>${wk ? `<div class="person-meta">Kamzor topics: ${wk}</div>` : ""}</div>`;
    }).join("") || '<div class="person-meta" style="margin-top:8px">Abhi koi mock nahi.</div>'}</div>`;
  }
  function cohortCard() {
    const c = cohortWeak().sort((a, b) => a.acc - b.acc).slice(0, 5); if (!c.length) return "";
    return `<div class="card"><div style="font-weight:700">👥 Sab students ke kamzor topics</div>${c.map((x) => `<div class="person-row"><div class="person-name">${esc(x.t)}</div><span class="pill pill-red">${x.acc}% sahi</span></div>`).join("")}<div class="person-meta" style="margin-top:6px">${TEAM} mocks ke result se. Progress tab me inka plan milega.</div></div>`;
  }
  function teamHead() {
    const vis = teamMocks.filter((m) => mockVisible(m) && (mockState(m) !== "closed" || (myJoin(m.id) || {}).submitted)).slice(0, 5);
    return teamTools() + `<div class="row section-title" style="margin-top:0"><span>🏆 ${TEAM} Team Mock Tests</span></div>` + (vis.map(teamMockCard).join("") || `<div class="card"><div class="person-meta">Abhi koi ${TEAM} mock live nahi hai. Naya aate hi yahan dikhega aur notification milega.</div></div>`) + cohortCard();
  }
  async function startTeamMock(id) {
    const m = teamMocks.find((x) => x.id === id), j = myJoin(id);
    if (!m || !j || j.submitted) return;
    if (mockState(m) !== "live") return showToast("Test abhi khula nahi hai ya band ho gaya.");
    const snap = await getDoc(doc(db, "teamMocks", id, "paper", "main"));
    if (!snap.exists()) return showToast("Paper abhi nahi mila.");
    quiz = { kind: "team", title: m.title, qs: snap.data().questions || [], ans: [], i: 0, done: false, meta: { mockId: id }, endAt: Math.min(Date.now() + m.durationMin * 60000, m.closesAt) };
    startQTimer(); render();
  }
  function parseQs(txt) {
    return txt.split(/\n\s*\n/).map((b) => {
      const g = (k) => ((b.match(new RegExp("^" + k + "\\s*[:)]\\s*(.+)$", "im")) || [])[1] || "").trim();
      const op = ["A", "B", "C", "D"].map((l) => ((b.match(new RegExp("^" + l + "\\s*[).:]\\s*(.+)$", "im")) || [])[1] || "").trim());
      return { q: g("Q"), options: op, answer: "ABCD".indexOf(g("Ans").toUpperCase()[0] || "?"), explanation: g("Exp"), topic: g("Topic") || "General" };
    }).filter((x) => x.q && x.options.every(Boolean) && x.answer >= 0);
  }
  function teamForm() {
    const dtv = (ms) => { const d = new Date(ms); return `${ds(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const o = openSheet(`<div class="sheet-title">🏆 Naya ${TEAM} Mock</div>
      <div class="field"><label>Title</label><input id="tmT"></div>
      <div class="field"><label>Exam</label><select id="tmE"><option>All</option>${opts(Object.keys(EXAMS))}</select></div>
      <div class="field"><label>Time (minute)</label><input type="number" id="tmD" value="60"></div>
      <div class="field"><label>Khulne ka time</label><input type="datetime-local" id="tmO" value="${dtv(Date.now())}"></div>
      <div class="field"><label>Band hone ka time</label><input type="datetime-local" id="tmC" value="${dtv(Date.now() + 3 * 864e5)}"></div>
      <div class="field"><label>Sawal — har sawal ke beech ek khali line</label><textarea id="tmQ" rows="10" placeholder="Q: Sawal likho\nA) option\nB) option\nC) option\nD) option\nAns: B\nExp: chhota explanation\nTopic: Polity: Parliament"></textarea></div>
      <button class="btn btn-primary" id="tmSave">Publish Mock</button>`);
    o.querySelector("#tmSave").onclick = busy(async () => {
      const qs = parseQs(document.getElementById("tmQ").value);
      if (qs.length < 5) return showToast(`${qs.length} sawal padhe gaye. Format check karo (kam se kam 5).`);
      const op = new Date(v("tmO")).getTime(), cl = new Date(v("tmC")).getTime();
      if (!(cl > op)) return showToast("Band hone ka time khulne ke baad ka rakho.");
      const ref = doc(collection(db, "teamMocks")), b = writeBatch(db);
      b.set(ref, { title: v("tmT") || `${TEAM} Mock`, exam: v("tmE"), durationMin: Number(v("tmD")) || 60, opensAt: op, closesAt: cl, questionCount: qs.length, joinCount: 0, submitCount: 0, agg: {}, createdBy: uid, createdAt: serverTimestamp() });
      b.set(doc(db, "teamMocks", ref.id, "paper", "main"), { questions: qs });
      await b.commit(); closeSheet(); showToast(`✅ ${qs.length} sawal ka mock publish ho gaya`);
    });
  }

  // ---------- 🧭 weak topics → personal study plan ----------
  const statsOf = (qs, ans) => { const m = {}; qs.forEach((q, i) => { const t = q.topic || "General"; (m[t] = m[t] || { t, c: 0, n: 0 }).n++; if (ans[i] === q.answer) m[t].c++; }); return Object.values(m); };
  function personalWeak() {
    const m = {}; S.study_tests.forEach((t) => (t.topics || []).forEach((x) => { const o = (m[x.t] = m[x.t] || { c: 0, n: 0 }); o.c += x.c; o.n += x.n; }));
    return Object.entries(m).filter(([, o]) => o.n >= 2 && o.c / o.n < 0.6).map(([t, o]) => ({ t, acc: Math.round(100 * o.c / o.n) }));
  }
  function cohortWeak() {
    const m = {}; teamMocks.forEach((mk) => Object.values(mk.agg || {}).forEach((x) => { const o = (m[x.t] = m[x.t] || { c: 0, n: 0 }); o.c += x.c || 0; o.n += x.n || 0; }));
    return Object.entries(m).filter(([, o]) => o.n >= 10 && o.c / o.n < 0.5).map(([t, o]) => ({ t, acc: Math.round(100 * o.c / o.n) }));
  }
  function weakPlanTopics() {
    const m = {}; personalWeak().forEach((x) => m[x.t] = { t: x.t, me: x.acc, all: null });
    cohortWeak().forEach((x) => { (m[x.t] = m[x.t] || { t: x.t, me: null, all: null }).all = x.acc; });
    const sc = (x) => (x.me == null ? 0 : 100 - x.me) + (x.all == null ? 0 : (100 - x.all) / 2);
    return Object.values(m).sort((a, b) => sc(b) - sc(a)).slice(0, 6);
  }
  function buildPlan() {
    const w = weakPlanTopics(), subs = subjects(); if (!w.length) return [];
    const sub = (t) => { const s = t.split(":")[0].trim(); return subs.includes(s) ? s : "General"; };
    return [...Array(7)].map((_, d) => {
      const t = w[d % w.length];
      return { date: ds(addDays(d)), items: d === 6 ? [{ title: "Hafte ka revision + Question Bank ki galtiyan", time: "07:00", mins: 60, subject: "General" }]
        : [{ title: `Revise: ${t.t}`, time: "07:00", mins: 45, subject: sub(t.t) }, { title: `Practice questions: ${t.t}`, time: "18:00", mins: 30, subject: sub(t.t) }] };
    });
  }
  function planCard() {
    const w = weakPlanTopics();
    return `<div class="card"><div style="font-weight:700">🧭 Meri Padhai Ka Plan</div>` + (w.length
      ? `<div class="person-meta" style="margin:6px 0 10px">Ye topics kamzor mile — pehle inpar kaam karo:</div>` + w.map((x) => `<div class="person-row"><div><div class="person-name">${esc(x.t)}</div><div class="person-meta">${x.me != null ? `Aapka accuracy ${x.me}%` : ""}${x.me != null && x.all != null ? " · " : ""}${x.all != null ? `Sab students ka ${x.all}%` : ""}</div></div><span class="pill pill-red">Weak</span></div>`).join("") + `<div class="person-meta" style="margin:10px 0">7 din ka plan: roz subah 7 baje revision (45 min) + shaam 6 baje practice (30 min), aakhri din revision.</div><button class="btn btn-primary" data-act="planApply">📌 Plan Tasks me jodo</button>`
      : '<div class="person-meta" style="margin:6px 0">Mock / practice tests do. Jaise hi kamzor topics milenge, yahan unka plan banega. Sab students ke kamzor topics bhi isme judte hain.</div>') + `</div>`;
  }

  // ---------- forms ----------
  const opts = (a, sel) => a.map((x) => `<option ${x === sel ? "selected" : ""}>${esc(x)}</option>`).join("");
  const v = (id) => document.getElementById(id).value.trim();
  const busy = (fn) => async () => { try { await fn(); } catch (e) { showToast("Kuch gadbad hui. Dobara try karo."); } };

  function taskForm() {
    const o = openSheet(`<div class="sheet-title">📌 Naya Task</div>
      <div class="field"><label>Kya padhna hai?</label><input id="tkTitle" placeholder="Jaise: Polity - Fundamental Rights"></div>
      <div class="field"><label>Subject</label><select id="tkSub">${opts(subjects())}</select></div>
      <div class="field"><label>Date</label><input type="date" id="tkDate" value="${ds()}"></div>
      <div class="field"><label>Time</label><input type="time" id="tkTime"></div>
      <div class="field"><label>Kitne minute?</label><input type="number" id="tkMins" value="45" min="5"></div>
      <div class="field"><label>Repeat</label><select id="tkRep"><option value="1">Sirf ek din</option><option value="7">Agle 7 din roz</option><option value="30">Agle 30 din roz</option></select></div>
      <button class="btn btn-primary" id="tkSave">Save Task</button>`);
    o.querySelector("#tkSave").onclick = busy(async () => {
      const title = v("tkTitle"); if (!title) return showToast("Task ka naam likho.");
      const base = new Date(v("tkDate") + "T00:00:00"), n = Number(v("tkRep"));
      const b = writeBatch(db);
      for (let i = 0; i < n; i++) {
        const d = new Date(base); d.setDate(d.getDate() + i);
        b.set(doc(col("study_tasks")), { title, subject: v("tkSub"), date: ds(d), time: v("tkTime"), mins: Number(v("tkMins")) || 30, done: false, createdAt: serverTimestamp() });
      }
      await b.commit(); closeSheet(); showToast("Task save ho gaya ✅");
    });
  }

  function goalForm() {
    const o = openSheet(`<div class="sheet-title">🎯 Naya Goal</div>
      <div class="field"><label>Exam / Goal</label><select id="gEx">${opts(Object.keys(EXAMS))}</select></div>
      <div class="field"><label>Goal ka naam</label><input id="gTitle" placeholder="Jaise: UPSC 2027 Prelims"></div>
      <div class="field"><label>Exam ki date (optional)</label><input type="date" id="gDate"></div>
      <div class="field"><label>Roz kitne ghante padhna hai?</label><input type="number" id="gHrs" value="6" min="1" max="16"></div>
      <div class="person-meta" style="margin-bottom:12px">Syllabus ke topics apne aap judd jayenge, aap baad me edit kar sakte ho.</div>
      <button class="btn btn-primary" id="gSave">Goal Banao</button>`);
    o.querySelector("#gSave").onclick = busy(async () => {
      const exam = v("gEx"), title = v("gTitle") || exam;
      const gref = doc(col("study_goals")), b = writeBatch(db);
      b.set(gref, { exam, title, targetDate: v("gDate"), dailyHours: Number(v("gHrs")) || 0, createdAt: serverTimestamp() });
      Object.entries(EXAMS[exam]).forEach(([sub, tps]) => tps.forEach((name) => b.set(doc(col("study_topics")), { goalId: gref.id, subject: sub, name, status: "todo", createdAt: serverTimestamp() })));
      await b.commit(); closeSheet(); showToast("Goal set ho gaya 🎯");
    });
  }

  function noteForm(n) {
    const o = openSheet(`<div class="sheet-title">${n ? "Note Edit" : "Naya Note"}</div>
      <div class="field"><label>Title</label><input id="nTitle" value="${esc(n?.title || "")}"></div>
      <div class="field"><label>Subject</label><select id="nSub">${opts(subjects(), n?.subject)}</select></div>
      <div class="field"><label>Note</label><textarea id="nBody" rows="8">${esc(n?.body || "")}</textarea></div>
      <button class="btn btn-primary" id="nSave">Save Note</button>
      ${n ? `<button class="btn btn-outline" style="margin-top:10px" id="nPin">${n.pinned ? "Unpin" : "📌 Pin"}</button><button class="btn btn-outline" style="margin-top:10px;color:var(--red)" id="nDel">🗑️ Delete</button>` : ""}`);
    o.querySelector("#nSave").onclick = busy(async () => {
      const d = { title: v("nTitle") || "Untitled", subject: v("nSub"), body: document.getElementById("nBody").value, updatedAt: Date.now() };
      if (n) await upd("study_notes", n.id, d); else await add("study_notes", { ...d, pinned: false });
      closeSheet(); showToast("Note save ho gaya");
    });
    if (n) {
      o.querySelector("#nPin").onclick = busy(async () => { await upd("study_notes", n.id, { pinned: !n.pinned }); closeSheet(); });
      o.querySelector("#nDel").onclick = busy(async () => { if (confirm("Note delete karein?")) { await del("study_notes", n.id); closeSheet(); } });
    }
  }

  function testForm() {
    const o = openSheet(`<div class="sheet-title">📊 Mock Test Score</div>
      <div class="field"><label>Test ka naam</label><input id="tsName" placeholder="Mock Test 1"></div>
      <div class="field"><label>Aapke marks</label><input type="number" id="tsScore" step="0.01"></div>
      <div class="field"><label>Total marks</label><input type="number" id="tsTotal" value="100"></div>
      <button class="btn btn-primary" id="tsSave">Save</button>`);
    o.querySelector("#tsSave").onclick = busy(async () => {
      const score = Number(v("tsScore")), total = Number(v("tsTotal"));
      if (!(total > 0) || !(score >= 0) || score > total) return showToast("Marks sahi daalo.");
      await add("study_tests", { name: v("tsName") || "Mock Test", score, total, date: ds() });
      closeSheet();
    });
  }

  // ---------- actions ----------
  function handle(e) {
    const el = e.target.closest("[data-act]"); if (!el) return;
    const id = el.dataset.id, a = el.dataset.act;
    const run = busy(async () => {
      if (a === "tab") { tab = el.dataset.v; render(); }
      else if (a === "docUpload") await docUpload();
      else if (a === "docOpen") { const d = S.study_docs.find((x) => x.id === id); if (d) { try { await openStudyDoc(d.path); } catch (e) { showToast("File khul nahi paayi."); } } }
      else if (a === "docDel") { const d = S.study_docs.find((x) => x.id === id); if (d && confirm("Ye file delete karein?")) { try { await deleteStudyDoc(d.path); await del("study_docs", id); showToast("Delete ho gayi."); } catch (e) { showToast("Delete nahi ho paayi."); } } }
      else if (a === "taskAdd") taskForm();
      else if (a === "taskDone") { const t = S.study_tasks.find((x) => x.id === id); await upd("study_tasks", id, { done: !t.done });
        if (!t.done) { const w = weekStats().cur; showToast(w.n >= 5 && w.d / w.n < 0.8 && (w.d + 1) / w.n >= 0.8 && wk(t.date) === wk(ds()) ? `🏆 Weekly Champion! ⭐ badge + 🎁 ${TEAM} Team gift unlock — Progress tab me claim karo` : "Shabaash! 💪"); } }
      else if (a === "taskDel") { await del("study_tasks", id); }
      else if (a === "goalAdd") goalForm();
      else if (a === "goalOpen") { openSheet(goalSheet(id)); openGoal = id; }
      else if (a === "topic") { const t = S.study_topics.find((x) => x.id === id); const nx = { todo: "doing", doing: "done", done: "todo" }[t.status]; await upd("study_topics", id, nx === "done" ? { status: nx, doneAt: Date.now() } : { status: nx }); }
      else if (a === "topicAdd") {
        const name = v("tpName"), sub = v("tpSub") || "General"; if (!name) return;
        await add("study_topics", { goalId: id, subject: sub, name, status: "todo" });
      }
      else if (a === "goalDel") {
        if (!confirm("Goal aur uske topics delete karein?")) return;
        const b = writeBatch(db);
        S.study_topics.filter((x) => x.goalId === id).forEach((t) => b.delete(doc(db, "users", uid, "study_topics", t.id)));
        b.delete(doc(db, "users", uid, "study_goals", id)); await b.commit(); closeSheet();
      }
      else if (a === "joinMock") {
        const m = teamMocks.find((x) => x.id === id); if (!m) return;
        const b = writeBatch(db);
        b.set(doc(db, "teamMocks", id, "joins", uid), { uid, name: user.displayName || "", joinedAt: serverTimestamp() });
        b.set(doc(db, "users", uid, "study_joins", id), { joined: true, title: m.title, createdAt: serverTimestamp() });
        await b.commit(); showToast("✅ Join ho gaye!");
      }
      else if (a === "startTeamMock") await startTeamMock(id);
      else if (a === "teamNew") teamForm();
      else if (a === "teamDel") { if (confirm("Ye mock delete karein?")) await deleteDoc(doc(db, "teamMocks", id)); }
      else if (a === "planApply") {
        const pl = buildPlan(); if (!pl.length) return;
        const b = writeBatch(db);
        pl.forEach((d) => d.items.forEach((it) => b.set(doc(col("study_tasks")), { title: it.title, subject: it.subject, date: d.date, time: it.time, mins: it.mins, done: false, createdAt: serverTimestamp() })));
        await b.commit(); tab = "today"; render(); showToast("📌 7 din ka plan tasks me jud gaya!");
      }
      else if (a === "giftClaim") {
        const k = el.dataset.v, w = weekStats().list.find((x) => x.k === k); if (!w) return;
        await setDoc(doc(db, "giftClaims", `${uid}_${k}`), { uid, name: user.displayName || "", email: user.email || "", week: k, done: w.d, total: w.n, status: "pending", createdAt: serverTimestamp() });
        showToast(`🎁 Request ${TEAM} Team ko bhej di!`);
      }
      else if (a === "syllabusAdd") { tab = "course"; render(); }
      else if (a === "mockStart") await startMock();
      else if (a === "pyqStart") await startPYQ();
      else if (a === "qAns") { quiz.ans[quiz.i] = Number(el.dataset.v); render(); }
      else if (a === "qNav") { quiz.i += Number(el.dataset.v); render(); }
      else if (a === "qExit") { if (confirm("Test beech me chhodein?")) { quiz = null; render(); } }
      else if (a === "qSubmit") await submitQuiz();
      else if (a === "qDone") { quiz = null; render(); }
      else if (a === "qbAdd") qbForm();
      else if (a === "qbShow") { if (qbOpen.has(id)) qbOpen.delete(id); else qbOpen.add(id); render(); }
      else if (a === "qbDel") await del("study_qbank", id);
      else if (a === "noteAdd") noteForm();
      else if (a === "noteEdit") noteForm(S.study_notes.find((x) => x.id === id));
      else if (a === "testAdd") testForm();
      else if (a === "notifOn") {
        if (!("Notification" in window)) return showToast("Is browser me notifications support nahi.");
        const p = await Notification.requestPermission();
        await setDoc(doc(db, "users", uid, "study_prefs", "main"), { morningTime: (document.getElementById("stMorn") || {}).value || prefs.morningTime || "06:30", reminders: true }, { merge: true });
        showToast(p === "granted" ? "Reminders ON ✅" : "Permission nahi mili. Browser settings me allow karo.");
      }
      else if (a === "tmPreset") { if (!tm.running) { tm.total = tm.left = Number(el.dataset.v) * 60; render(); } }
      else if (a === "tmStart") {
        tm.subject = document.getElementById("fcSub")?.value || "General";
        tm.running = true; tm.endAt = Date.now() + tm.left * 1000;
        tm.id = setInterval(async () => {
          tm.left = Math.max(0, Math.ceil((tm.endAt - Date.now()) / 1000)); tick();
          if (tm.left === 0) { tmStop(); const m = Math.round(tm.total / 60); tm.left = tm.total; navigator.vibrate?.([300, 150, 300]); notify("🎉 Session complete!", "5 min ka break lo."); await tmLog(m); render(); }
        }, 500);
        render();
      }
      else if (a === "tmPause") { tm.left = Math.max(0, Math.ceil((tm.endAt - Date.now()) / 1000)); tmStop(); render(); }
      else if (a === "tmSave") {
        const el2 = Math.floor((tm.total - tm.left) / 60); tmStop(); tm.left = tm.total; await tmLog(el2); render();
      }
    });
    run();
  }
  root.addEventListener("click", handle);
  root.addEventListener("input", (e) => { if (e.target.id === "noteSearch") { noteQ = e.target.value; root.querySelector("#nList").innerHTML = notesList(); } });
  root.addEventListener("change", async (e) => {
    if (e.target.id === "dcFile") {
      pendingFile = e.target.files[0] || null;
      const m = root.querySelector("#dcMsg"); if (m && pendingFile) m.textContent = `Chuni hui: ${pendingFile.name} (${fmtSize(pendingFile.size)})`;
    }
    if (e.target.id === "stMorn") await setDoc(doc(db, "users", uid, "study_prefs", "main"), { morningTime: e.target.value, reminders: true }, { merge: true }).catch(() => {});
  });
  onSnapshot(query(collection(db, "giftClaims"), where("uid", "==", uid)), (snap) => { claims = snap.docs.map((d) => d.data()); queueRender(); }, () => {});
  onSnapshot(doc(db, "appConfig", "gifts"), (snap) => { giftCfg = snap.exists() ? snap.data() : {}; queueRender(); }, () => {});
  onSnapshot(query(collection(db, "teamMocks"), orderBy("opensAt", "desc"), limit(10)), (snap) => { teamMocks = snap.docs.map((d) => ({ id: d.id, ...d.data() })); announceNew(); queueRender(); }, () => {});
  loadAiMock();
  onSnapshot(doc(db, "appConfig", "team"), (snap) => { isTeam = snap.exists() && (snap.data().adminUids || []).includes(uid); queueRender(); }, () => { isTeam = false; });
  render();
}
