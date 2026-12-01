// study.js — Study Hub: goals + syllabus, daily tasks with time, morning motivation,
// typing speed test, notes, mock-test log and progress. Data is private per user:
// users/{uid}/study_* (see firestore.rules).
import { db, ROOT_PATH } from "./firebase-config.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, setDoc, onSnapshot, query, where, orderBy, limit, getDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { showToast, escapeHtml as esc } from "./common.js";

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
  let tab = "today", dailyAffair = null, affairLoading = true, openGoal = null, noteQ = "", claims = [], giftCfg = {}, teamMocks = [];

  root.innerHTML = `<div class="st-tabs" id="stTabs"></div><div id="stBody"></div>`;
  const body = root.querySelector("#stBody");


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
    if (tab === "typing" && typ.running) return; // test chalte waqt screen refresh nahi hoga
    if (tab !== "typing") typLeave();
    const tabs = [
      ["today", "🏠 Mission"], ["affairs", "📰 Current Affairs"],
      ["goals", "🎯 Goals"],
      ["typing", "⌨️ Typing Test"], ["notes", "📝 Notes"],
      ["tools", "🛠️ Student Tools"], ["progress", "📊 Progress"]
    ];
    root.querySelector("#stTabs").innerHTML = tabs.map(([k,l]) => `<div class="chip ${tab===k?"active":""}" data-act="tab" data-v="${k}">${l}</div>`).join("");
    const views = {today:vToday, affairs:vAffairs, goals:vGoals, typing:vTyping, tools:vTools, notes:vNotes, progress:vProgress};
    body.innerHTML = (views[tab] || vToday)();
    document.dispatchEvent(new CustomEvent("vikka:studytab", { detail: tab }));
    { // Home ke upar dikhne wala goal card (js/offers.js) — nazdeeki upcoming exam wala goal
      const td = ds(), g = S.study_goals.filter((x) => x.targetDate && x.targetDate >= td).sort((a, b) => a.targetDate.localeCompare(b.targetDate))[0] || primary();
      const c = g && g.createdAt;
      document.dispatchEvent(new CustomEvent("vikka:goal", { detail: g ? { title: g.title, exam: g.exam, date: g.targetDate || "", pct: goalPct(g), created: c && c.toMillis ? c.toMillis() : null } : null }));
    }
    if (tab === "typing") typBind();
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
      ${giftBanner()}
      <div class="stat-grid"><div class="stat-card"><div class="label">🔥 Study Streak</div><div class="value">${streak()} din</div></div><div class="stat-card"><div class="label">⌨️ Typing Best (WPM)</div><div class="value" style="font-size:1.05rem">${typBestText()}</div></div></div>
      <div class="card"><div class="st-row"><div class="st-ring" style="--p:${pct}"><span>${pct}%</span></div><div style="flex:1"><b>Daily Study Mission</b><div class="person-meta">${done}/${tasks.length} missions complete</div></div><button class="btn btn-primary" style="width:auto;padding:10px 14px" data-act="taskAdd">+ Mission</button></div></div>
      <div class="card">${tasks.length?tasks.map(taskRow).join(""):`<div class="empty-state" style="padding:20px"><div class="emoji">🎯</div>Aaj ka mission add karein.</div>`}</div>
      <div class="card"><b>📰 Aaj ki Current Affairs</b><p class="person-meta">Vikka Team ki daily post padhne ke liye Current Affairs tab kholen.</p><button class="btn btn-outline" data-act="tab" data-v="affairs">Current Affairs padhein</button></div>
      <div class="card"><div style="font-weight:700;margin-bottom:8px">⏰ Reminders</div>
        <div class="field"><label>Subah ki motivation ka time</label><input type="time" id="stMorn" value="${prefs.morningTime}"></div>
        <button class="btn btn-outline" data-act="notifOn">🔔 Notifications ON karo</button>
        <div class="person-meta" style="margin-top:8px">Mission ke time par reminder tab aata hai jab app khula ho ya install ho.</div></div>
      <div class="card"><b>🔄 Revision Reminder</b><p class="person-meta">Revision ke liye alag mission banayein aur time set karein, reminder usi schedule ke mutabik aayega.</p><button class="btn btn-outline" data-act="taskAdd">+ Revision Mission</button></div>
      <div class="card"><b>⌨️ Typing Speed Test</b><p class="person-meta">Hindi ya English me apni typing speed (WPM) aur accuracy check karein.</p><button class="btn btn-outline" data-act="tab" data-v="typing">Typing Test shuru karein</button></div>`;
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

  function vNotes() {
    return `<button class="btn btn-primary" data-act="noteAdd" style="margin-bottom:12px">📝 Naya Note</button>
    <div class="field"><input id="noteSearch" placeholder="🔍 Notes me dhundo…" value="${esc(noteQ)}"></div><div class="card" id="nList">${notesList()}</div>`;
  }
  function notesList() {
    const q = noteQ.toLowerCase();
    const l = S.study_notes.filter((n) => !q || (n.title + n.body + n.subject).toLowerCase().includes(q)).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    return l.map((n) => `<div class="st-note" data-act="noteEdit" data-id="${n.id}"><div class="row"><div style="font-weight:600">${n.pinned ? "📌 " : ""}${esc(n.title)}</div><span class="pill pill-gray">${esc(n.subject || "General")}</span></div><div class="b">${esc(n.body)}</div></div>`).join("") || `<div class="empty-state" style="padding:24px"><div class="emoji">📝</div>Koi note nahi mila.</div>`;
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
    <div class="section-title">📚 Subject-wise time</div><div class="card">${Object.entries(bySub).sort((a, b) => b[1] - a[1]).map(([s, m]) => `<div class="person-row"><div class="person-name">${esc(s)}</div><span class="pill pill-gray">${fmtMin(m)}</span></div>`).join("") || '<div class="person-meta">Abhi koi record nahi.</div>'}</div>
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
  function alerts() {
    const a = [], today = ds(), g = primary(), now = new Date();
    const over = S.study_tasks.filter((t) => t.date < today && !t.done).length;
    if (over >= 3) a.push(["orange", `${over} purane tasks chhoot gaye. Aaj unhe nipta lo ya naye din par daalo.`]);
    const last = [...activeDays()].sort().pop();
    if (last) { const gap = Math.floor((new Date(today) - new Date(last)) / 864e5); if (gap >= 2) a.push(["red", `${gap} din se koi padhai record nahi hui. Aaj ek mission complete karke streak wapas shuru karo.`]); }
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
    return a;
  }
  const alertsHtml = () => alerts().map(([l, t]) => `<div class="st-alert ${l}">${l === "red" ? "🚨" : "⚠️"} ${esc(t)}</div>`).join("");
  function levelCard() {
    const x = xpInfo(), w = weekStats(), c = w.cur, p = c.n ? Math.round(100 * c.d / c.n) : 0;
    return `<div class="card"><div class="row"><div><div style="font-weight:700">⚡ Level ${x.L} · ${x.title}</div><div class="person-meta">${x.xp} XP · agle level me ${x.next} XP</div></div><span class="pill pill-orange">⭐ ${w.champs} Weekly</span></div>
    <div class="st-bar" style="margin:10px 0"><i style="width:${x.pct}%;background:var(--orange)"></i></div>
    <div class="person-meta"><b>Weekly Challenge:</b> ${c.n < 5 ? "Is hafte kam se kam 5 tasks plan karo" : `80% tasks complete karo → ⭐ Champion badge (${c.d}/${c.n}, ${p}%)`}</div>
    ${c.n >= 5 ? `<div class="st-bar" style="margin-top:8px"><i style="width:${Math.min(100, Math.round(p / 0.8))}%;background:${p >= 80 ? "var(--green)" : "var(--blue)"}"></i></div>` : ""}</div>`;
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

  // ---------- 🧭 weak topics → personal study plan ----------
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
      : '<div class="person-meta" style="margin:6px 0">Mock test ka score Progress me jodo. Jaise hi kamzor topics milenge, yahan unka plan banega. Sab students ke kamzor topics bhi isme judte hain.</div>') + `</div>`;
  }

  // ---------- ⌨️ Typing Speed Test (English + हिन्दी) ----------
  // Result sirf is device par (localStorage) save hota hai — Firestore / rules me koi badlav nahi.
  const TYPE_TEXT = {
    en: [
      "Typing is a skill that improves with regular practice. Sit straight, keep your eyes on the screen and let your fingers rest lightly on the keys. Speed will come naturally once you stop making mistakes.",
      "A small shop in every village can become a centre of service. People come to apply for documents, pay bills and collect information. Honest and quick work earns trust, and trust brings more customers every day.",
      "Education opens many doors in life. A student who studies with a plan, revises every week and takes mock tests regularly is always better prepared for the final examination than one who studies in a hurry.",
      "The government has started many online services so that citizens can finish their work without standing in long queues. A person can now apply for a certificate, check a result or make a payment from home.",
      "Good health is the greatest wealth. Walk every morning, drink enough water, eat simple food and sleep on time. A healthy body keeps the mind calm and helps us work with more energy and focus.",
      "Time once lost never returns. Successful people make a daily list, finish the important tasks first and avoid wasting hours on useless things. Small steps taken every day lead to big results over many months.",
      "Trees give us fresh air, shade, fruit and wood. When we plant more trees and protect the forests, we keep our rivers clean and our weather balanced for the children who will live here after us.",
      "Farmers work hard in the heat and the cold to grow grain, fruit and vegetables for the whole country. Fair prices, good seeds and timely help from the government can make their lives easier and happier.",
      "Computers and mobile phones have changed the way we learn and work. We can read books, send money and talk to friends far away within seconds, but we must use these tools wisely and safely.",
      "Honesty is the best policy. A person who speaks the truth and keeps his promises is respected by everyone. Trust takes years to build but only a moment to break, so guard it carefully."
    ],
    hi: [
      "भारत एक विशाल देश है जहाँ अनेक भाषाएँ बोली जाती हैं और अलग-अलग धर्मों के लोग मिलजुलकर रहते हैं। यही विविधता हमारे देश की सबसे बड़ी ताकत है। हर राज्य की अपनी संस्कृति, खानपान और पहनावा है, फिर भी सब लोग स्वयं को भारतीय कहने पर गर्व महसूस करते हैं।",
      "शिक्षा मनुष्य के जीवन को नई दिशा देती है। जो विद्यार्थी नियमित रूप से अध्ययन करता है और अपने समय का सही उपयोग करता है, वह अपने लक्ष्य तक अवश्य पहुँचता है। परिश्रम का फल देर से मिल सकता है, परंतु वह हमेशा मीठा होता है।",
      "स्वस्थ रहने के लिए प्रतिदिन सुबह जल्दी उठकर टहलना चाहिए। संतुलित भोजन, पर्याप्त नींद और थोड़ा व्यायाम शरीर को निरोगी रखते हैं। जब शरीर स्वस्थ होता है तो मन भी प्रसन्न रहता है और हम हर काम पूरे उत्साह के साथ कर पाते हैं।",
      "गाँवों में आज भी खेती लोगों की आय का मुख्य साधन है। किसान दिन-रात मेहनत करके अनाज, फल और सब्जियाँ उगाता है, जिससे पूरे देश का पेट भरता है। सरकार समय-समय पर किसानों की सहायता के लिए नई योजनाएँ चलाती रहती है।",
      "आज के समय में कंप्यूटर और मोबाइल हमारे जीवन का अभिन्न अंग बन गए हैं। इनकी सहायता से हम घर बैठे फॉर्म भर सकते हैं, पैसे भेज सकते हैं और दुनिया भर की जानकारी पा सकते हैं। फिर भी इनका उपयोग सोच-समझकर करना चाहिए।",
      "समय बहुत मूल्यवान होता है। जो बीत गया वह कभी लौटकर नहीं आता, इसलिए हर पल का सदुपयोग करना चाहिए। सफल लोग अपने काम को कल पर नहीं टालते, बल्कि आज ही शुरू कर देते हैं और धीरे-धीरे अपनी मंजिल तक पहुँच जाते हैं।",
      "वृक्ष हमारे सच्चे मित्र हैं। वे हमें शुद्ध हवा, छाया, फल और लकड़ी देते हैं। यदि हम अधिक से अधिक पेड़ लगाएँगे तो पर्यावरण स्वच्छ रहेगा और आने वाली पीढ़ियों को भी एक सुंदर तथा हरी-भरी धरती मिलेगी।",
      "सरकारी नौकरी की तैयारी करने वाले युवाओं के लिए टाइपिंग एक आवश्यक कौशल है। नियमित अभ्यास से गति और शुद्धता दोनों बढ़ती हैं। शुरुआत में धीरे टाइप करें, गलतियाँ कम करें और फिर धीरे-धीरे अपनी गति बढ़ाते जाएँ।"
    ]
  };
  const TYP_DURS = [60, 120, 300];
  const typ = { lang: "en", dur: 60, words: [], res: [], running: false, done: false, startAt: 0, timer: null, result: null };
  const typLoad = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
  const typStore = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  const typBest = () => typLoad("stTypingBest", {});
  const typBestText = () => { const b = typBest(); return [b.en ? `EN ${b.en}` : "", b.hi ? `हि ${b.hi}` : ""].filter(Boolean).join(" · ") || "—"; };
  const fmtClock = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

  function typSetup() {
    clearInterval(typ.timer);
    const pool = TYPE_TEXT[typ.lang].slice().sort(() => Math.random() - 0.5), need = (typ.dur / 60) * 90;
    let ws = [];
    for (let k = 0; ws.length < need; k++) ws = ws.concat(pool[k % pool.length].split(/\s+/));
    Object.assign(typ, { words: ws, res: [], running: false, done: false, startAt: 0, timer: null, result: null });
  }
  const typLeave = () => { if (typ.running || typ.done) typSetup(); };

  function vTyping() {
    if (typ.done && typ.result) return typResult();
    const hi = typ.lang === "hi", b = typBest();
    const spans = typ.words.map((w, i) => `<span class="tp-w${i === 0 ? " cur" : ""}">${esc(w)}</span>`).join(" ");
    return `<div class="card"><div style="font-weight:800;font-size:1.05rem">⌨️ Typing Speed Test</div>
      <div class="person-meta" style="margin:5px 0 12px">Neeche likha text dekh kar type karo. Pehla akshar dabate hi timer shuru hoga. Har word ke baad Space dabao.</div>
      <div class="field"><label>Bhasha</label><div class="chip-group">
        <div class="chip ${hi ? "" : "active"}" data-act="typLang" data-v="en">English</div>
        <div class="chip ${hi ? "active" : ""}" data-act="typLang" data-v="hi">हिन्दी</div></div></div>
      <div class="field"><label>Time</label><div class="chip-group">${TYP_DURS.map((d) => `<div class="chip ${typ.dur === d ? "active" : ""}" data-act="typDur" data-v="${d}">${d / 60} min</div>`).join("")}</div></div>
      <div class="person-meta">🏅 Best (Net WPM): English ${b.en || "—"} · हिन्दी ${b.hi || "—"}</div></div>
    <div class="card">
      <div class="tp-stats"><div><small>Time</small><b id="tpTime">${fmtClock(typ.dur)}</b></div><div><small>Net WPM</small><b id="tpWpm">0</b></div><div><small>Accuracy</small><b id="tpAcc">100%</b></div></div>
      <div class="tp-box ${hi ? "tp-hi" : ""}" id="tpBox" data-act="typFocus" lang="${hi ? "hi" : "en"}">${spans}</div>
      <input id="tpIn" class="tp-in" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" lang="${hi ? "hi" : "en"}" placeholder="${hi ? "यहाँ टाइप करो…" : "Type here…"}">
      <div class="st-btns"><button class="btn btn-outline" data-act="typNew">🔄 Naya Text</button></div>
      ${hi ? '<div class="person-meta" style="margin-top:10px">Hindi type karne ke liye phone ya computer ka Hindi (Devanagari) keyboard on karo.</div>' : ""}</div>`;
  }
  function typBind() { const i = document.getElementById("tpIn"); if (i && !typ.done) setTimeout(() => i.focus({ preventScroll: true }), 0); }

  // Net WPM = sahi words ke characters (space samet) / 5 / minutes. Gross = sab typed characters.
  function typStats(endMs, minMs = 1000) {
    const len = (s) => [...s].length;
    let typed = 0, good = 0, ok = 0;
    typ.res.forEach((r) => { typed += len(r.w) + 1; if (r.ok) { good += len(r.w) + 1; ok++; } });
    const mins = Math.max(endMs - typ.startAt, minMs) / 60000;
    return { gross: Math.round(typed / 5 / mins), net: Math.round(good / 5 / mins), acc: typ.res.length ? Math.round(100 * ok / typ.res.length) : 100, ok, bad: typ.res.length - ok, words: typ.res.length };
  }
  function typStart() {
    typ.running = true; typ.startAt = Date.now();
    clearInterval(typ.timer); typ.timer = setInterval(typTick, 250);
  }
  function typTick() {
    if (!typ.running) return;
    const left = Math.max(0, Math.ceil((typ.startAt + typ.dur * 1000 - Date.now()) / 1000)), st = typStats(Date.now(), 3000);
    const set = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
    set("tpTime", fmtClock(left)); set("tpWpm", String(st.net)); set("tpAcc", st.acc + "%");
    if (left === 0) typFinish();
  }
  function typPaint(partial) {
    const cur = document.querySelectorAll("#tpBox .tp-w")[typ.res.length], w = typ.words[typ.res.length];
    if (cur && w != null) cur.classList.toggle("warn", !!partial && !w.startsWith(partial));
  }
  function typCommit(w) {
    const i = typ.res.length, exp = typ.words[i]; if (exp == null) return;
    const ok = w === exp; typ.res.push({ w, exp, ok });
    const sp = document.querySelectorAll("#tpBox .tp-w");
    if (sp[i]) sp[i].className = "tp-w " + (ok ? "ok" : "bad");
    const nx = sp[i + 1], bx = document.getElementById("tpBox");
    if (nx) { nx.className = "tp-w cur"; if (bx) bx.scrollTop = Math.max(0, nx.offsetTop - 44); }
    if (typ.res.length >= typ.words.length) typFinish();
  }
  function typOnInput(inp) {
    if (typ.done) return;
    const val = inp.value.normalize("NFC");
    if (!typ.running) { if (!val.trim()) { inp.value = ""; return; } typStart(); }
    const parts = val.split(/\s+/), rest = parts.pop();
    if (parts.length) { parts.filter(Boolean).forEach(typCommit); if (typ.done) return; inp.value = rest; }
    typPaint(rest);
  }
  function typFinish() {
    if (!typ.running) return;
    clearInterval(typ.timer); typ.running = false;
    const end = Math.min(Date.now(), typ.startAt + typ.dur * 1000), st = typStats(end), b = typBest();
    const r = { ...st, lang: typ.lang, dur: typ.dur, ts: Date.now(), wrong: typ.res.filter((x) => !x.ok).slice(0, 12), newBest: false };
    if (st.words >= 5 && st.net > (b[typ.lang] || 0)) { r.newBest = true; b[typ.lang] = st.net; typStore("stTypingBest", b); }
    if (st.words > 0) typStore("stTypingHist", [{ lang: r.lang, dur: r.dur, net: r.net, acc: r.acc, ts: r.ts }, ...typLoad("stTypingHist", [])].slice(0, 10));
    typ.result = r; typ.done = true; render();
  }
  function typResult() {
    const r = typ.result, hi = r.lang === "hi", h = typLoad("stTypingHist", []).slice(0, 5);
    return `<div class="card" style="text-align:center"><div class="person-meta">${hi ? "हिन्दी" : "English"} · ${r.dur / 60} min</div>
      <div class="st-timer" style="margin:6px 0 2px">${r.net}</div><div class="person-meta">Net WPM (sahi words ke hisaab se)</div>
      ${r.newBest ? '<div class="pill pill-green" style="margin-top:8px">🏅 Naya Best!</div>' : ""}</div>
    <div class="stat-grid"><div class="stat-card"><div class="label">Gross WPM</div><div class="value">${r.gross}</div></div><div class="stat-card"><div class="label">Accuracy</div><div class="value">${r.acc}%</div></div>
      <div class="stat-card"><div class="label">Sahi words</div><div class="value">${r.ok}</div></div><div class="stat-card"><div class="label">Galat words</div><div class="value">${r.bad}</div></div></div>
    ${r.wrong.length ? `<div class="card"><div style="font-weight:700;margin-bottom:6px">Galat words (sahi → aapne likha)</div>${r.wrong.map((x) => `<div class="person-row"><div class="person-name">${esc(x.exp)}</div><span class="pill pill-red">${esc(x.w)}</span></div>`).join("")}</div>` : ""}
    <div class="st-btns" style="margin-bottom:14px"><button class="btn btn-primary" data-act="typNew">🔄 Dobara Try Karo</button></div>
    ${h.length ? `<div class="section-title">Pichhle results (is device par)</div><div class="card">${h.map((x) => `<div class="person-row"><div><div class="person-name">${x.net} WPM · ${x.acc}%</div><div class="person-meta">${x.lang === "hi" ? "हिन्दी" : "English"} · ${x.dur / 60} min · ${new Date(x.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</div></div></div>`).join("")}</div>` : ""}`;
  }
  typSetup();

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
      else if (a === "typLang") { typ.lang = el.dataset.v === "hi" ? "hi" : "en"; typSetup(); render(); }
      else if (a === "typDur") { typ.dur = TYP_DURS.includes(Number(el.dataset.v)) ? Number(el.dataset.v) : 60; typSetup(); render(); }
      else if (a === "typNew") { typSetup(); render(); }
      else if (a === "typFocus") { const i = document.getElementById("tpIn"); if (i) i.focus(); }
      else if (a === "noteAdd") noteForm();
      else if (a === "noteEdit") noteForm(S.study_notes.find((x) => x.id === id));
      else if (a === "testAdd") testForm();
      else if (a === "notifOn") {
        if (!("Notification" in window)) return showToast("Is browser me notifications support nahi.");
        const p = await Notification.requestPermission();
        await setDoc(doc(db, "users", uid, "study_prefs", "main"), { morningTime: (document.getElementById("stMorn") || {}).value || prefs.morningTime || "06:30", reminders: true }, { merge: true });
        showToast(p === "granted" ? "Reminders ON ✅" : "Permission nahi mili. Browser settings me allow karo.");
      }
    });
    run();
  }
  root.addEventListener("click", handle);
  root.addEventListener("paste", (e) => { if (e.target.id === "tpIn") e.preventDefault(); });
  root.addEventListener("input", (e) => { if (e.target.id === "tpIn") { typOnInput(e.target); return; } if (e.target.id === "noteSearch") { noteQ = e.target.value; root.querySelector("#nList").innerHTML = notesList(); } });
  root.addEventListener("change", async (e) => {
    if (e.target.id === "stMorn") await setDoc(doc(db, "users", uid, "study_prefs", "main"), { morningTime: e.target.value, reminders: true }, { merge: true }).catch(() => {});
  });
  onSnapshot(query(collection(db, "giftClaims"), where("uid", "==", uid)), (snap) => { claims = snap.docs.map((d) => d.data()); queueRender(); }, () => {});
  onSnapshot(doc(db, "appConfig", "gifts"), (snap) => { giftCfg = snap.exists() ? snap.data() : {}; queueRender(); }, () => {});
  onSnapshot(query(collection(db, "teamMocks"), orderBy("opensAt", "desc"), limit(10)), (snap) => { teamMocks = snap.docs.map((d) => ({ id: d.id, ...d.data() })); queueRender(); }, () => {});
  render();
}
