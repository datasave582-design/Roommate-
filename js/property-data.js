// property-data.js — PG / Hostel / Makan Malik feature.
//
// Feature flag:  appConfig/features { landlordEnabled: bool }   (OFF by default = doc missing)
//   Vikaa Team switches it ON/OFF from /vikaa/ → "Makan Malik" tab. Firestore rules enforce it too.
// Data:
//   properties/{ownerUid}          one property per Makan Malik / PG / Hostel account (code issued by Vikaa Team)
//   propertyCodes/{code}           code → { propertyId, ownerUid, name, type }   (created only by Vikaa Team)
//   propertyLinks/{roomId}         a Room Admin's room connected to a property (id = roomId, one link per room)
import { db } from "./firebase-config.js";
import {
  doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, collection, query, where,
  runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

export const TYPE_LABEL = { landlord: "Makan Malik", pg: "PG", hostel: "Hostel" };
const FEATURES = () => doc(db, "appConfig", "features");

// ---------- Feature flags (appConfig/features: landlordEnabled, adsEnabled) ----------
const flags = (s) => ({ landlordEnabled: s.exists() && s.data().landlordEnabled === true, adsEnabled: s.exists() && s.data().adsEnabled === true });
export async function getFeatures() {
  try { return flags(await getDoc(FEATURES())); }
  catch (e) { return { landlordEnabled: false, adsEnabled: false }; }
}
export function listenFeatures(cb) {
  return onSnapshot(FEATURES(), (s) => cb(flags(s)), () => cb({ landlordEnabled: false, adsEnabled: false }));
}
export async function setFeature(key, on) { // Vikaa Team only (rules); merge keeps the other flag
  await setDoc(FEATURES(), { [key]: !!on, updatedAt: serverTimestamp() }, { merge: true });
}
export const setLandlordEnabled = (on) => setFeature("landlordEnabled", on);

// ---------- Makan Malik / PG / Hostel side ----------
export async function createProperty(uid, { propertyType, name, phone, address, city, totalRooms }) {
  await setDoc(doc(db, "properties", uid), {
    propertyId: uid, ownerUid: uid, propertyType, name, phone, address, city,
    totalRooms: totalRooms || 0,
    code: null, status: "pending",   // becomes "active" when Vikaa Team issues the code
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
}
export function listenMyProperty(uid, cb) {
  return onSnapshot(doc(db, "properties", uid),
    (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null),
    (err) => { console.error("property listener:", err); cb(null, err); });
}
export function listenLinksForOwner(uid, cb) {
  const q = query(collection(db, "propertyLinks"), where("ownerUid", "==", uid), where("status", "==", "active"));
  return onSnapshot(q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.connectedAt?.seconds || 0) - (a.connectedAt?.seconds || 0))),
    (err) => console.error("links listener:", err));
}

// ---------- Vikaa Team: one unique code per property ----------
const CODE_PREFIX = { landlord: "MM", pg: "PG", hostel: "HS" };
function randomCode(type) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = (CODE_PREFIX[type] || "MM") + "-";
  for (let i = 0; i < 5; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
export async function issuePropertyCode(property) {
  let code = null;
  await runTransaction(db, async (tx) => {
    const pRef = doc(db, "properties", property.id);
    const pSnap = await tx.get(pRef);
    if (!pSnap.exists()) throw { userMessage: "Property nahi mili." };
    if (pSnap.data().code) { code = pSnap.data().code; return; } // already issued — never replace silently
    let codeRef;
    for (let i = 0; i < 8; i++) {
      const c = randomCode(pSnap.data().propertyType);
      codeRef = doc(db, "propertyCodes", c);
      if (!(await tx.get(codeRef)).exists()) { code = c; break; }
    }
    if (!code) throw { userMessage: "Unique code nahi ban paya, dobara try karo." };
    tx.set(codeRef, {
      code, propertyId: property.id, ownerUid: pSnap.data().ownerUid,
      name: pSnap.data().name, type: pSnap.data().propertyType, createdAt: serverTimestamp()
    });
    tx.update(pRef, { code, codeIssuedAt: serverTimestamp(), status: "active", updatedAt: serverTimestamp() });
  });
  return code;
}
export async function listLinksForProperty(propertyId) {
  const snap = await getDocs(query(collection(db, "propertyLinks"), where("propertyId", "==", propertyId), where("status", "==", "active")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- Room Admin side: connect / disconnect (any time) ----------
export async function connectRoomToProperty({ roomId, adminUid, code, room, adminName, adminPhone }) {
  const c = String(code || "").trim().toUpperCase();
  if (c.length < 4) throw { code: "invalid-argument", userMessage: "Pehle PG / Hostel / Makan Malik ka code daalo." };
  const snap = await getDoc(doc(db, "propertyCodes", c));
  if (!snap.exists()) throw { code: "not-found", userMessage: "Ye code galat hai. PG / Hostel / Makan Malik se sahi code poochho." };
  const p = snap.data();
  await setDoc(doc(db, "propertyLinks", roomId), {
    roomId, adminUid, code: c,
    propertyId: p.propertyId, ownerUid: p.ownerUid, propertyName: p.name, propertyType: p.type,
    roomName: room?.name || "", flatNumber: room?.flatNumber || "",
    adminName: String(adminName || "").slice(0, 80), adminPhone: String(adminPhone || "").slice(0, 15),
    status: "active", connectedAt: serverTimestamp()
  });
  return p;
}
export async function disconnectRoom(roomId) {
  await updateDoc(doc(db, "propertyLinks", roomId), { status: "disconnected", disconnectedAt: serverTimestamp() });
}
export function listenRoomLink(roomId, cb) {
  return onSnapshot(doc(db, "propertyLinks", roomId),
    (s) => cb(s.exists() && s.data().status === "active" ? { id: s.id, ...s.data() } : null),
    (err) => { console.error("link listener:", err); cb(null); });
}
