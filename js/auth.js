// auth.js — Firebase Authentication + users/{uid} profile handling
import { auth, db, ROOT_PATH } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, onAuthStateChanged, updateProfile,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { assertClean } from "./badwords.js";
import { assertDeviceFree, claimDevice, deviceAllows } from "./device.js";
import { openSupport } from "./support.js";
import {
  doc, setDoc, getDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

/**
 * Register a new user. `role` is written ONCE at account creation and is
 * never editable from the client afterwards (Firestore rules enforce this —
 * see firestore.rules). Selecting a role on the landing page only decides
 * which profile gets created; it grants no privilege by itself.
 */
export async function registerUser({ name, email, mobile, password, role }) {
  assertClean(name);
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await updateProfile(cred.user, { displayName: name });
    await createProfile(cred.user, { name, email, mobile, role });
  } catch (err) {
    // Don't leave a half-made account (login exists, profile missing) behind.
    try { await cred.user.delete(); } catch (e) { /* ignore */ }
    throw err;
  }
  return cred.user;
}

/** users/{uid} profile banata hai (email/password aur Google dono rasta yahi use karte hain). */
export async function createProfile(user, { name, email, mobile, role }) {
  assertClean(name);
  await assertDeviceFree(user.uid);   // is device par pehle se dusra account ho to yahin ruk jao
  await setDoc(doc(db, "users", user.uid), {
    uid: user.uid,
    name,
    email: email || user.email || "",
    phone: mobile || "",
    photoURL: user.photoURL || "",
    role,               // roomAdmin | landlord | roommate
    status: "active",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  await claimDevice(user.uid);        // ab ye device is account ke naam lock
}

// ---- Google (Gmail) sign-in ----
// Popup pehle; popup block ho (kuch mobile / PWA browsers) to redirect. Redirect se lautne par
// index.html `finishGoogleRedirect()` chalata hai.
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
export async function googleSignIn() {
  try {
    return (await signInWithPopup(auth, googleProvider)).user;
  } catch (err) {
    if (err && (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")) {
      await signInWithRedirect(auth, googleProvider);
      return null;               // page redirect ho gaya
    }
    throw err;
  }
}
export async function finishGoogleRedirect() {
  try { return (await getRedirectResult(auth))?.user || null; } catch (e) { return null; }
}

export async function loginUser(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function logoutUser() {
  await signOut(auth);
}

export async function resetPassword(email) {
  await sendPasswordResetEmail(auth, email);
}

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

/**
 * Wait for auth state + load profile, then redirect to the correct
 * dashboard for that user's role. Used as a route guard at the top of
 * every protected page.
 */
export function requireAuth({ expectedRole, onReady }) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = ROOT_PATH + "index.html";
      return;
    }
    let profile = null;
    try { profile = await getUserProfile(user.uid); }
    catch (err) {
      document.body.innerHTML = '<div style="min-height:100vh;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:sans-serif;">' +
        '<div style="font-size:2.4rem">📡</div><div>Profile load nahi ho paya. Internet check karke dobara try karo.</div>' +
        '<button onclick="location.reload()" style="padding:12px 22px;border:none;border-radius:12px;background:#5B4BDB;color:#fff;font-weight:700">Retry</button></div>';
      return;
    }
    if (!profile) {
      window.location.href = ROOT_PATH + "index.html";
      return;
    }
    if (expectedRole && profile.blocked) {
      document.body.innerHTML = '<div style="min-height:100vh;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:sans-serif;">' +
        '<div style="font-size:2.4rem">🚫</div><div style="font-weight:800;font-size:1.1rem">Aapka account block hai</div><div>Vikaa Team ne ye account band kiya hai. Madad ke liye team se baat karo.</div>' +
        '<button id="blkHelp" style="padding:12px 22px;border:none;border-radius:12px;background:#FFB43A;color:#17163A;font-weight:700">📝 Team ko likho</button>' +
        '<button id="blkOut" style="padding:12px 22px;border:none;border-radius:12px;background:#5B4BDB;color:#fff;font-weight:700">Logout</button></div>';
      document.getElementById("blkHelp").onclick = () => openSupport({ user, profile, tab: "complaint" });
      document.getElementById("blkOut").onclick = async () => { await signOut(auth); window.location.href = ROOT_PATH + "index.html"; };
      return;
    }
    if (expectedRole) {
      // Ek device = ek account. Purane users ka lock pehli baar login par ban jata hai.
      if (!(await deviceAllows(user.uid))) {
        document.body.innerHTML = '<div style="min-height:100vh;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:sans-serif;">' +
          '<div style="font-size:2.4rem">📵</div><div style="font-weight:800;font-size:1.1rem">Is device par dusra account hai</div><div>Ek device se sirf ek account chal sakta hai. Apne pehle wale account se login karo, ya Vikaa Team se baat karo.</div>' +
          '<button id="devHelp" style="padding:12px 22px;border:none;border-radius:12px;background:#FFB43A;color:#17163A;font-weight:700">📝 Team ko likho</button>' +
          '<button id="devOut" style="padding:12px 22px;border:none;border-radius:12px;background:#5B4BDB;color:#fff;font-weight:700">Logout</button></div>';
        document.getElementById("devHelp").onclick = () => openSupport({ user, profile, tab: "complaint" });
        document.getElementById("devOut").onclick = async () => { await signOut(auth); window.location.href = ROOT_PATH + "index.html"; };
        return;
      }
      claimDevice(user.uid).catch(() => {});
    }
    if (expectedRole && profile.role !== expectedRole) {
      // Logged-in user trying to open a dashboard that isn't theirs — bounce
      // them to their actual role's dashboard, never trust the URL.
      const dest = { roomAdmin: "admin/dashboard.html", landlord: "landlord/dashboard.html", roommate: "roommate/dashboard.html" };
      window.location.href = ROOT_PATH + (dest[profile.role] || "index.html");
      return;
    }
    onReady(user, profile);
  });
}
