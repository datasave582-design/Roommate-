// chat-data.js — "Mukharji Nagar" group chat + personal (1-to-1) chats.
//   groupMessages/{id}               {uid, name, text, createdAt}
//   dmChats/{uidA_uidB}              {members, names{uid:name}, lastText, lastAt, lastBy, reads{uid:ts}, blockedBy[]}
//   dmChats/{id}/messages/{id}       {uid, text, createdAt}
import { db } from "./firebase-config.js";
import {
  doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

export const GROUP_NAME = "Mukharji Nagar";   // default; Vikka Team appConfig/chat.groupName se badal sakti hai
export function listenGroupName(cb) {
  return onSnapshot(doc(db, "appConfig", "chat"), (s) => cb((s.exists() && String(s.data().groupName || "").trim()) || GROUP_NAME), () => cb(GROUP_NAME));
}
export const MAX_LEN = 500;
const mapMsg = (d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) });

// ---------- Group ----------
export function listenGroup(cb, n = 80) {
  const q = query(collection(db, "groupMessages"), orderBy("createdAt", "desc"), limit(n));
  return onSnapshot(q, (snap) => cb(snap.docs.map(mapMsg).reverse()), (e) => { console.error("group:", e); cb([], e); });
}
export const sendGroup = (me, text) =>
  addDoc(collection(db, "groupMessages"), { uid: me.uid, name: me.name, text, createdAt: serverTimestamp() });
export const deleteGroupMessage = (id) => deleteDoc(doc(db, "groupMessages", id));

// ---------- Personal chats ----------
export const dmId = (a, b) => [a, b].sort().join("_");
export function listenInbox(uid, cb) {
  const q = query(collection(db, "dmChats"), where("members", "array-contains", uid), orderBy("lastAt", "desc"), limit(50));
  return onSnapshot(q, (snap) => cb(snap.docs.map(mapMsg)), (e) => { console.error("inbox:", e); cb([], e); });
}
export function listenChat(chatId, cb) {
  return onSnapshot(doc(db, "dmChats", chatId), (s) => cb(s.exists() ? { id: s.id, ...s.data({ serverTimestamps: "estimate" }) } : null), () => cb(null));
}
export function listenDmMessages(chatId, cb, n = 100) {
  const q = query(collection(db, "dmChats", chatId, "messages"), orderBy("createdAt", "desc"), limit(n));
  return onSnapshot(q, (snap) => cb(snap.docs.map(mapMsg).reverse()), () => cb([]));
}
export async function chatExists(chatId) {
  try { return (await getDoc(doc(db, "dmChats", chatId))).exists(); } catch (e) { return false; }
}
export async function sendDm(me, other, text) {
  const id = dmId(me.uid, other.uid), ref = doc(db, "dmChats", id);
  const preview = text.slice(0, 80);
  if (!(await getDoc(ref)).exists()) {
    const members = [me.uid, other.uid].sort();
    await setDoc(ref, {
      members, names: { [me.uid]: me.name, [other.uid]: other.name },
      lastText: preview, lastAt: serverTimestamp(), lastBy: me.uid, reads: { [me.uid]: serverTimestamp() }
    });
  } else {
    await updateDoc(ref, { lastText: preview, lastAt: serverTimestamp(), lastBy: me.uid, ["reads." + me.uid]: serverTimestamp() });
  }
  await addDoc(collection(ref, "messages"), { uid: me.uid, text, createdAt: serverTimestamp() });
  return id;
}
export const markRead = (chatId, uid) =>
  updateDoc(doc(db, "dmChats", chatId), { ["reads." + uid]: serverTimestamp() }).catch(() => {});
export function setBlocked(chat, uid, on) {
  const cur = chat.blockedBy || [];
  const next = on ? [...new Set([...cur, uid])] : cur.filter((x) => x !== uid);
  return updateDoc(doc(db, "dmChats", chat.id), { blockedBy: next });
}
export function isUnread(chat, uid) {
  if (!chat.lastAt || chat.lastBy === uid) return false;
  const seen = chat.reads?.[uid]?.seconds || 0;
  return (chat.lastAt.seconds || 0) > seen;
}
