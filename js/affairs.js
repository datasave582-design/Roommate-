// affairs.js — Daily Current Affairs ke date helpers (India time, IST) + Vikka Team ke reminder ki jaanch.
// Posts dailyAffairs/{YYYY-MM-DD} me rehti hain. Students ko post us date par (server ki IST date se) apne aap dikhne lagti hai —
// ye rule firestore.rules me hai, isliye kisi ke phone ki galat date se aage ki post nahi khul sakti.
import { db } from "./firebase-config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const DAY = 864e5;
const WD = ["Ravivar", "Somvar", "Mangalvar", "Budhvar", "Guruvar", "Shukravar", "Shanivar"];

/** India ki aaj ki date (YYYY-MM-DD) + offset din. */
export const istDate = (offset = 0) => new Date(Date.now() + 330 * 60000 + offset * DAY).toISOString().slice(0, 10);
export const addDaysStr = (str, n) => new Date(Date.parse(str + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const dateNum = (str) => Number(String(str).replace(/-/g, ""));
export const niceDate = (str) => {
  const d = new Date(Date.parse(str + "T00:00:00Z"));
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()} (${WD[d.getUTCDay()]})`;
};
export const isDateStr = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");

const WHEN = { 0: "🚨 Aaj ki", 1: "⏰ Kal ki (1 din pehle)", 2: "⏰ Parso ki (2 din pehle)" };

/** Aaj, kal aur parso ki post bani hai ya nahi (Team ke reminder ke liye). */
export async function aheadStatus() {
  const out = [];
  for (const n of [0, 1, 2]) {
    const date = istDate(n);
    let exists = false;
    try { exists = (await getDoc(doc(db, "dailyAffairs", date))).exists(); } catch (e) { /* ignore */ }
    out.push({ date, daysBefore: n, exists, label: WHEN[n] });
  }
  return out;
}

/** Reminder ka text; sab bani ho to null. */
export function reminderText(status) {
  const missing = status.filter((s) => !s.exists);
  return missing.length ? missing.map((m) => `${m.label} current affairs abhi nahi daali — ${niceDate(m.date)}`) : null;
}
