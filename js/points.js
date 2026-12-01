// points.js — daily login points. +10 once per IST (UTC+5:30) day, stored in userPoints/{uid}.
// Firestore rules re-check the amount and the day, so the client can't cheat.
import { db } from "./firebase-config.js";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { showToast } from "./common.js";

export const DAILY_POINTS = 10;
export function istDay(d = new Date()) {
  const t = new Date(d.getTime() + 330 * 60000);
  return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
}

export async function claimDailyPoints(uid) {
  const ref = doc(db, "userPoints", uid), today = istDay();
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, { uid, points: DAILY_POINTS, totalLogins: 1, lastDay: today, updatedAt: serverTimestamp() });
      return { points: DAILY_POINTS, gained: DAILY_POINTS };
    }
    const d = snap.data();
    if (d.lastDay >= today) return { points: d.points, gained: 0 };
    await updateDoc(ref, { points: d.points + DAILY_POINTS, totalLogins: d.totalLogins + 1, lastDay: today, updatedAt: serverTimestamp() });
    return { points: d.points + DAILY_POINTS, gained: DAILY_POINTS };
  } catch (e) { console.warn("points:", e); return null; } // never block the app for points
}

// Fills a header chip like "⭐ 120" and shows a toast the first time each day.
export async function mountPoints(chipEl, uid) {
  const r = await claimDailyPoints(uid);
  if (!r || !chipEl) return;
  chipEl.textContent = "⭐ " + r.points;
  chipEl.title = "Aapke points";
  chipEl.classList.remove("hidden");
  if (r.gained) showToast(`🎉 Aaj ke login ke +${r.gained} points mile!`);
}
