// device.js — "ek device par ek hi account".
//   deviceLocks/{deviceId} {uid, createdAt}  — pehla account jo is device par bana/login hua, wo lock le leta hai.
// deviceId browser me (localStorage + cookie) rakhi jati hai. Web app me ye 100% pakka nahi ho sakta:
// browser data saaf karne, incognito ya doosra browser use karne par nayi id ban jati hai.
// Vikaa Team (Notice tab) kisi ka lock hata sakti hai.
import { db } from "./firebase-config.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const KEY = "vikaaDeviceId";
const OLD_KEY = "vik" + "kaDeviceId"; // purane naam wali id bhi chalti rahe (device lock na toote)

export function getDeviceId() {
  let id = null;
  try { id = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY); } catch (e) { /* ignore */ }
  if (!id) { const m = document.cookie.match(new RegExp("(?:^|; )(?:" + KEY + "|" + OLD_KEY + ")=([A-Za-z0-9-]{20,64})")); if (m) id = m[1]; }
  if (!id || !/^[A-Za-z0-9-]{20,64}$/.test(id)) {
    id = (self.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join("-").padEnd(24, "0");
  }
  try { localStorage.setItem(KEY, id); } catch (e) { /* ignore */ }
  try { document.cookie = KEY + "=" + id + ";max-age=63072000;path=/;SameSite=Lax"; } catch (e) { /* ignore */ }
  return id;
}

const deviceError = () => {
  const e = new Error("device-locked");
  e.userMessage = "Is device par pehle se ek account bana hua hai. Ek device se sirf ek account allowed hai. Usi account se login karo ya Vikaa Team se baat karo.";
  return e;
};

const isDenied = (e) => !!e && (e.code === "permission-denied" || /insufficient permissions|permission-denied/i.test(e.message || ""));

/** Lock ki sthiti: "free" | "mine" | "other" | "unknown".
 *  Rules ke hisaab se doosre account ka lock padhna permission-denied deta hai -> wahi "other" hai. */
async function lockState(ref, uid) {
  try {
    const s = await getDoc(ref);
    if (!s.exists()) return "free";
    return s.data().uid === uid ? "mine" : "other";
  } catch (e) {
    return isDenied(e) ? "other" : "unknown";   // network error = unknown (user ko rokna nahi)
  }
}

/** true = is device par ye user ok hai (ya lock abhi khali hai). */
export async function deviceAllows(uid) {
  try { return (await lockState(doc(db, "deviceLocks", getDeviceId()), uid)) !== "other"; }
  catch (e) { return true; }   // koi bhi anjaan error: user ko rokna nahi
}

/** Is device ko user ke naam lock karo. Doosre user ka lock ho to deviceError throw. Lock pehle se apna ho to kuch nahi. */
export async function claimDevice(uid) {
  let ref;
  try { ref = doc(db, "deviceLocks", getDeviceId()); } catch (e) { return; }
  const st = await lockState(ref, uid);
  if (st === "other") throw deviceError();
  if (st !== "free") return;
  try { await setDoc(ref, { uid, createdAt: serverTimestamp() }); }
  catch (e) { if ((await lockState(ref, uid)) === "other") throw deviceError(); }
}

/** Registration se pehle (profile banane se pehle) check. */
export async function assertDeviceFree(uid) {
  if (!(await deviceAllows(uid))) throw deviceError();
}
