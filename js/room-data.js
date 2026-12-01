// room-data.js — shared Firestore logic for Room Admin + Roommate portals.
// Balance model (Splitwise-style):
//   share(person)    = sum of their shared-expense split allocations + personal expenses owned by them
//   spent(person)    = sum of expenses they actually paid (paidBy) out of pocket
//   sent / received  = payments + settlements the person gave / got (payment.paidBy -> payment.paidTo)
//   paid(person)     = spent + sent - received            ("bhara" — net money the person put in)
//   balance(person)  = paid - share   → positive = credit (lena hai), negative = due (dena hai), 0 = settled
// Sum of all balances in a room is always 0.
import { db } from "./firebase-config.js";
import {
  collection, doc, addDoc, updateDoc, getDoc, getDocs, setDoc, deleteField,
  query, where, orderBy, limit, startAfter, onSnapshot, serverTimestamp,
  runTransaction, writeBatch
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { generateRoomCode, monthKey } from "./common.js";

export const DEFAULT_CATEGORIES = ["Food/Grocery","Electricity","Internet","Rent","Water","Cleaning","Household","Travel","Medicine","Other"];

// ---------- Room creation (unique code via transaction) ----------
export async function createRoom(adminUid, { name, flatNumber, address, city, rent, dueDate, description }) {
  const roomRef = doc(collection(db, "rooms"));
  let code;
  await runTransaction(db, async (tx) => {
    let codeRef, codeSnap;
    for (let i = 0; i < 8; i++) {
      code = generateRoomCode();
      codeRef = doc(db, "roomCodes", code);
      codeSnap = await tx.get(codeRef);
      if (!codeSnap.exists()) break;
      code = null;
    }
    if (!code) throw new Error("Could not generate a unique room code, please try again.");

    tx.set(roomRef, {
      roomId: roomRef.id,
      adminUid,
      name, flatNumber, address, city,
      monthlyRent: rent || 0,
      rentDueDate: dueDate || null,
      description: description || "",
      code,
      memberCount: 1,
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    tx.set(codeRef, { roomId: roomRef.id, createdAt: serverTimestamp() });
    tx.update(doc(db, "users", adminUid), { roomId: roomRef.id, updatedAt: serverTimestamp() });
  });

  // The admin's own member-entry MUST be written as a separate request, after
  // the transaction above has actually committed. Firestore rules resolve
  // get()/exists() calls against the database state at the START of a
  // transaction — they never see writes made earlier in that same
  // transaction. isRoomAdmin() (used by the members/{uid} create rule) reads
  // the room via get(), so if this write stayed inside the transaction that
  // creates the room itself, the rule would always see "room doesn't exist
  // yet" and reject it — which is exactly what was happening before this fix.
  await setDoc(doc(db, "rooms", roomRef.id, "members", adminUid), {
    uid: adminUid, role: "admin", status: "active", joinedAt: serverTimestamp()
  });

  return roomRef.id;
}

export async function getRoomByAdmin(adminUid) {
  const q = query(collection(db, "rooms"), where("adminUid", "==", adminUid), limit(1));
  const snap = await getDocs(q);
  return snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() };
}

// Direct single-document lookup — used instead of getRoomByAdmin() as the
// primary path on dashboard load. A `where(adminUid==...)` collection query's
// security rule can't always be proven safe by Firestore's query validator,
// which silently denies it; reading rooms/{roomId} by the id already stored
// on the user's own profile (users/{uid}.roomId, set in createRoom()) is a
// single-document read and doesn't hit that restriction.
export async function getRoomById(roomId) {
  const snap = await getDoc(doc(db, "rooms", roomId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export function listenRoom(roomId, cb) {
  return onSnapshot(doc(db, "rooms", roomId), (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null));
}

// ---------- Join requests ----------
export async function requestJoinRoom(uid, code, profile = {}) {
  const codeSnap = await getDoc(doc(db, "roomCodes", code.trim().toUpperCase()));
  if (!codeSnap.exists()) throw { code: "not-found", message: "Invalid room code." };
  const roomId = codeSnap.data().roomId;
  const existing = await getDocs(query(collection(db, "joinRequests"),
    where("uid", "==", uid), where("roomId", "==", roomId), where("status", "==", "pending")));
  if (!existing.empty) return existing.docs[0].id;
  const ref = await addDoc(collection(db, "joinRequests"), {
    uid, roomId, status: "pending",
    // Copied here so the Room Admin can see who is asking BEFORE approval
    // (a pending user's own profile is not readable by the admin yet).
    name: String(profile.name || "").slice(0, 80),
    phone: String(profile.phone || "").slice(0, 15),
    createdAt: serverTimestamp()
  });
  return ref.id;
}

export function listenPendingRequests(roomId, cb) {
  const q = query(collection(db, "joinRequests"), where("roomId", "==", roomId), where("status", "==", "pending"));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => {
      const data = d.data();
      return { id: d.id, ...data, user: { name: data.name || "New roommate", phone: data.phone || "" } };
    }));
  }, (err) => console.error("joinRequests listener:", err));
}

export async function approveJoinRequest(requestId, roomId, uid) {
  const batch = writeBatch(db);
  batch.set(doc(db, "rooms", roomId, "members", uid), {
    uid, role: "roommate", status: "active", joinedAt: serverTimestamp()
  });
  batch.update(doc(db, "joinRequests", requestId), { status: "approved", resolvedAt: serverTimestamp() });
  batch.update(doc(db, "users", uid), { roomId, updatedAt: serverTimestamp() });
  await batch.commit();
  await addNotification(uid, { title: "Request Approved 🎉", message: "You've been added to the room.", type: "system", relatedId: roomId });
}

export async function rejectJoinRequest(requestId) {
  await updateDoc(doc(db, "joinRequests", requestId), { status: "rejected", resolvedAt: serverTimestamp() });
}

export function listenMembers(roomId, cb) {
  const q = query(collection(db, "rooms", roomId, "members"), where("status", "in", ["active", "inactive"]));
  return onSnapshot(q, async (snap) => {
    const members = await Promise.all(snap.docs.map(async (d) => {
      const data = d.data();
      let profile = { name: "Unknown" };
      try {
        const userSnap = await getDoc(doc(db, "users", data.uid));
        if (userSnap.exists()) profile = userSnap.data();
      } catch (e) { /* keep placeholder */ }
      return { ...data, profile };
    }));
    cb(members);
  }, (err) => console.error("members listener:", err));
}

export async function setMemberStatus(roomId, uid, status) {
  await updateDoc(doc(db, "rooms", roomId, "members", uid), { status });
}

// ---------- Categories ----------
export async function addCustomCategory(roomId, name) {
  await setDoc(doc(db, "rooms", roomId, "categories", name), { name, createdAt: serverTimestamp() });
}
export function listenCategories(roomId, cb) {
  return onSnapshot(collection(db, "rooms", roomId, "categories"), (snap) => {
    cb(snap.docs.map(d => d.data().name));
  });
}

// ---------- Expenses ----------
export async function addExpense(roomId, actorUid, expense) {
  const ref = await addDoc(collection(db, "rooms", roomId, "expenses"), {
    ...expense,
    createdBy: actorUid,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  await logAudit(roomId, actorUid, "expense_added", "expense", ref.id);
  return ref.id;
}
export async function updateExpense(roomId, expenseId, actorUid, patch) {
  await updateDoc(doc(db, "rooms", roomId, "expenses", expenseId), { ...patch, updatedAt: serverTimestamp() });
  await logAudit(roomId, actorUid, "expense_edited", "expense", expenseId);
}
export async function archiveExpense(roomId, expenseId, actorUid) {
  await updateDoc(doc(db, "rooms", roomId, "expenses", expenseId), { archived: true, updatedAt: serverTimestamp() });
  await logAudit(roomId, actorUid, "expense_archived", "expense", expenseId);
}

export function listenExpenses(roomId, monthKey, cb, pageSize = 100) {
  const q = query(
    collection(db, "rooms", roomId, "expenses"),
    where("month", "==", monthKey),
    orderBy("date", "desc"),
    limit(pageSize)
  );
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

// ---------- Payments ----------
export async function addPayment(roomId, actorUid, payment) {
  const ref = await addDoc(collection(db, "rooms", roomId, "payments"), {
    ...payment,
    createdBy: actorUid,
    createdAt: serverTimestamp()
  });
  await logAudit(roomId, actorUid, "payment_recorded", "payment", ref.id);
  return ref.id;
}
export function listenPayments(roomId, monthKey, cb) {
  const q = query(
    collection(db, "rooms", roomId, "payments"),
    where("month", "==", monthKey),
    orderBy("date", "desc")
  );
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

// ---------- Balance calculation (client-side, derived — never stored as editable) ----------
// payments:    {paidBy, paidTo?, amountPaise}. Old payments without paidTo are treated as
//              "given to the Room Admin" (adminUid) — that's how they were used before.
// settlements: {fromUid, toUid, amountPaise}  (already filtered to the month being shown)
export function computeBalances(members, expenses, payments, settlements = [], adminUid = null) {
  const b = {};
  members.forEach(m => { b[m.uid] = { name: m.profile.name, share: 0, spent: 0, sent: 0, received: 0 }; });

  expenses.filter(e => !e.archived).forEach(e => {
    if (b[e.paidBy]) b[e.paidBy].spent += e.amountPaise;      // jisne jeb se bhara, usko credit
    if (e.expenseType === "personal") {
      if (b[e.personalOwner]) b[e.personalOwner].share += e.amountPaise;
    } else {
      (e.splits || []).forEach(s => { if (b[s.uid]) b[s.uid].share += s.amountPaise; });
    }
  });
  payments.forEach(p => {
    const to = p.paidTo || (p.paidBy !== adminUid ? adminUid : null);
    if (b[p.paidBy]) b[p.paidBy].sent += p.amountPaise;
    if (to && b[to]) b[to].received += p.amountPaise;
  });
  settlements.forEach(s => {
    if (b[s.fromUid]) b[s.fromUid].sent += s.amountPaise;
    if (b[s.toUid]) b[s.toUid].received += s.amountPaise;
  });

  return Object.entries(b).map(([uid, v]) => {
    const paid = v.spent + v.sent - v.received;
    return { uid, name: v.name, share: v.share, spent: v.spent, sent: v.sent, received: v.received, paid, balance: paid - v.share };
  });
}

// Settlements are saved with a month; older ones without it fall back to their date.
export function settlementsForMonth(list, mk) {
  return list.filter(s => {
    if (s.month) return s.month === mk;
    const d = s.date?.toDate?.() || s.createdAt?.toDate?.() || new Date();
    return monthKey(d) === mk;
  });
}

// Total of all dues (what is still to be paid between roommates)
export function totalDue(balanceList) {
  return balanceList.reduce((s, b) => s + (b.balance < 0 ? -b.balance : 0), 0);
}

// Greedy debt-simplification: minimum transfers to settle all balances
export function suggestSettlements(balanceList) {
  const debtors = balanceList.filter(b => b.balance < 0).map(b => ({ ...b, amt: -b.balance })).sort((a, b) => b.amt - a.amt);
  const creditors = balanceList.filter(b => b.balance > 0).map(b => ({ ...b, amt: b.balance })).sort((a, b) => b.amt - a.amt);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0) transfers.push({ fromUid: debtors[i].uid, fromName: debtors[i].name, toUid: creditors[j].uid, toName: creditors[j].name, amountPaise: pay });
    debtors[i].amt -= pay; creditors[j].amt -= pay;
    if (debtors[i].amt <= 0) i++;
    if (creditors[j].amt <= 0) j++;
  }
  return transfers;
}

export async function recordSettlement(roomId, actorUid, settlement) {
  const ref = await addDoc(collection(db, "rooms", roomId, "settlements"), {
    ...settlement,
    status: "completed",
    date: serverTimestamp(),
    createdAt: serverTimestamp()
  });
  await logAudit(roomId, actorUid, "settlement_recorded", "settlement", ref.id);
  return ref.id;
}
export function listenSettlements(roomId, cb) {
  const q = query(collection(db, "rooms", roomId, "settlements"), orderBy("createdAt", "desc"), limit(50));
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    (err) => console.error("settlements listener:", err));
}

// ---------- Notifications ----------
export async function addNotification(recipientUid, { title, message, type, relatedId }) {
  await addDoc(collection(db, "users", recipientUid, "notifications"), {
    title, message, type: type || "system", relatedId: relatedId || null,
    read: false, createdAt: serverTimestamp()
  });
}
export async function notifyRoom(roomId, members, payload, excludeUid) {
  const targets = members.filter(m => m.status === "active" && m.uid !== excludeUid);
  await Promise.all(targets.map(m => addNotification(m.uid, payload)));
}
export function listenMyNotifications(uid, cb) {
  const q = query(collection(db, "users", uid, "notifications"), orderBy("createdAt", "desc"), limit(30));
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}
export async function markNotificationRead(uid, notifId) {
  await updateDoc(doc(db, "users", uid, "notifications", notifId), { read: true });
}
export async function markAllNotificationsRead(uid, notifs) {
  const batch = writeBatch(db);
  notifs.filter(n => !n.read).forEach(n => batch.update(doc(db, "users", uid, "notifications", n.id), { read: true }));
  await batch.commit();
}

// ---------- Audit log ----------
async function logAudit(roomId, actorUid, action, targetType, targetId) {
  await addDoc(collection(db, "auditLogs"), {
    roomId, actorUid, action, targetType, targetId, timestamp: serverTimestamp()
  }).catch(() => {}); // never block the primary action on audit-log failure
}
