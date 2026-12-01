// study-docs.js — student apna course / coaching ka syllabus, time-table, notes (PDF, photo, Word, PPT…) rakh sake.
// Files Firebase Storage me: studyDocs/{uid}/… (sirf owner padh / likh sakta hai — storage.rules).
// Details (naam, kind, path) Firestore me: users/{uid}/study_docs.
import { app } from "./firebase-config.js";
import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js";

export const DOC_MAX_MB = 5, DOC_MAX_FILES = 10;
const TYPES = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", txt: "text/plain"
};
export const DOC_ACCEPT = Object.keys(TYPES).map((e) => "." + e).join(",");
const storage = getStorage(app);

export const fmtSize = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";

export async function uploadStudyDoc(uid, file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!TYPES[ext]) throw Error("Sirf PDF, photo, Word, PPT, Excel ya text file chalegi.");
  if (file.size > DOC_MAX_MB * 1048576) throw Error(`File ${DOC_MAX_MB} MB se badi hai (${fmtSize(file.size)}). Vikka Tools me chhoti karke dobara try karo.`);
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-60);
  const path = `studyDocs/${uid}/${Date.now()}_${safe}`;
  try { await uploadBytes(ref(storage, path), file, { contentType: TYPES[ext] }); }
  catch (e) { throw Error(e && String(e.code).includes("unauthorized") ? "Upload ki permission nahi mili (Storage rules deploy honi baaki hain)." : "Upload nahi ho paya. Internet check karke dobara try karo."); }
  return { path, name: file.name.slice(0, 100), size: file.size, type: TYPES[ext] };
}

// Mobile par await ke baad window.open block ho jata hai, isliye pehle khali tab kholte hain.
export async function openStudyDoc(path) {
  const w = window.open("about:blank", "_blank");
  try {
    const url = await getDownloadURL(ref(storage, path));
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { if (w) w.close(); throw e; }
}

export const deleteStudyDoc = (path) => deleteObject(ref(storage, path)).catch((e) => { if (!String(e && e.code).includes("object-not-found")) throw e; });
