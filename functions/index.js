// studyAI — secure proxy to the Claude API. The API key lives ONLY here (Firebase secret),
// never in the browser. Requires login, clamps inputs and limits calls per user per day.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const admin = require("firebase-admin");
const { FieldValue } = require("firebase-admin/firestore");
admin.initializeApp();
// Must match your Firestore database location (e.g. "asia-south1" for Mumbai).
const REGION = "us-central1";

const KEY = defineSecret("ANTHROPIC_API_KEY");
const MODEL = "claude-sonnet-5-5";
// Kharch par control: har student ke liye roz DAILY_LIMIT calls, aur SAB students ke liye milakar GLOBAL_DAILY_LIMIT.
// Console me Firestore `appConfig/ai` {perUser: 3, globalDaily: 150} bana kar bina deploy ke badal sakte ho (0 = AI band).
const DAILY_LIMIT = 3;
const GLOBAL_DAILY_LIMIT = 150;

const s = (x, n) => String(x == null ? "" : x).slice(0, n);
const list = (a, n, m) => (Array.isArray(a) ? a : []).slice(0, n).map((x) => s(x, m));

async function claude(system, user, maxTokens) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY.value(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] })
  });
  if (!r.ok) throw new HttpsError("internal", "AI service error");
  const j = await r.json();
  return (j.content || []).map((c) => c.text || "").join("");
}

function parseQuestions(text, count) {
  const m = text.replace(/```json|```/g, "").match(/\{[\s\S]*\}/);
  if (!m) throw new HttpsError("internal", "Bad AI response");
  let parsed;
  try { parsed = JSON.parse(m[0]); } catch (e) { throw new HttpsError("internal", "Bad AI response"); }
  const arr = (parsed.questions || [])
    .filter((q) => q && q.q && Array.isArray(q.options) && q.options.length === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4)
    .slice(0, count)
    .map((q) => ({ q: s(q.q, 600), options: q.options.map((o) => s(o, 200)), answer: q.answer, explanation: s(q.explanation, 500), topic: s(q.topic, 80) }));
  if (arr.length < 3) throw new HttpsError("internal", "Too few questions");
  return arr;
}

exports.studyAI = onCall({ secrets: [KEY], timeoutSeconds: 120, maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Login required");
  const d = req.data || {};
  const mode = ["mock", "pyq", "coach"].includes(d.mode) ? d.mode : null;
  if (!mode) throw new HttpsError("invalid-argument", "Bad mode");

  const db = admin.firestore();
  const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);   // India ka din
  const ref = db.doc(`aiUsage/${req.auth.uid}_${day}`);
  const totalRef = db.doc(`aiUsage/_total_${day}`);
  let perUser = DAILY_LIMIT, globalDaily = GLOBAL_DAILY_LIMIT;
  try {
    const c = await db.doc("appConfig/ai").get();
    if (c.exists) {
      if (Number.isInteger(c.data().perUser) && c.data().perUser >= 0) perUser = c.data().perUser;
      if (Number.isInteger(c.data().globalDaily) && c.data().globalDaily >= 0) globalDaily = c.data().globalDaily;
    }
  } catch (e) { /* defaults */ }
  await db.runTransaction(async (t) => {
    const [snap, tot] = await Promise.all([t.get(ref), t.get(totalRef)]);
    const n = snap.exists ? snap.data().n : 0, all = tot.exists ? tot.data().n : 0;
    if (all >= globalDaily) throw new HttpsError("resource-exhausted", "LIMIT_REACHED_GLOBAL");
    if (n >= perUser) throw new HttpsError("resource-exhausted", "LIMIT_REACHED_USER");
    t.set(ref, { n: n + 1, uid: req.auth.uid });
    t.set(totalRef, { n: all + 1 });
  });

  if (mode === "coach") {
    const text = await claude(
      "You are a strict but caring study mentor for Indian government-exam aspirants. Reply in simple Hinglish, max 5 short lines: 1) honest assessment, 2) biggest mistake/drift, 3) exactly 2 actions for tomorrow. No fluff, no false praise.",
      "Student stats: " + s(d.stats, 1500), 500);
    return { text: s(text, 900) };
  }

  const count = Math.min(Math.max(parseInt(d.count, 10) || 10, 3), 15);
  const exam = s(d.exam, 60);
  const schema = '{"questions":[{"q":"question","options":["A","B","C","D"],"answer":0,"explanation":"short Hinglish explanation","topic":"Subject: Topic"}]}';
  const system = "You are an expert paper-setter for Indian competitive exams. Output ONLY valid JSON matching: " + schema + ". answer is the 0-based index of the single correct option. Questions must be factually accurate and unambiguous; if unsure of a fact, choose a different question. Questions in English, explanations in simple Hinglish.";
  let user;
  if (mode === "mock") {
    user = `Exam: ${exam}. Create a ${count}-question mock test (MCQ, 4 options) ONLY from these topics the student is studying, spread across them, mixed easy/medium/hard:\n${list(d.topics, 40, 90).join("\n")}`;
  } else {
    const year = parseInt(d.year, 10) || 2024;
    user = `Exam: ${exam}. Create ${count} ORIGINAL practice MCQs matching the pattern, difficulty and style of the ${year} ${exam} paper${d.subject ? " for subject: " + s(d.subject, 60) : " (mixed subjects)"}. These are practice questions in that style, NOT copies of the real paper.`;
  }
  const text = await claude(system, user, 4500);
  return { questions: parseQuestions(text, count) };
});

// ---- Team mock counters (so students can see "N students joined" without reading others' data) ----
exports.onMockJoin = onDocumentCreated({ document: "teamMocks/{mockId}/joins/{uid}", region: REGION }, (e) =>
  admin.firestore().doc(`teamMocks/${e.params.mockId}`).update({ joinCount: FieldValue.increment(1) }));

// ---- Aggregate per-topic accuracy of all students → used for "weak topics" + study plan ----
exports.onMockResult = onDocumentCreated({ document: "teamMocks/{mockId}/results/{uid}", region: REGION }, (e) => {
  const d = e.data && e.data.data() || {};
  const up = { submitCount: FieldValue.increment(1) };
  (Array.isArray(d.topics) ? d.topics : []).slice(0, 40).forEach((x) => {
    if (!x || x.t == null) return;
    const n = Math.max(0, x.n | 0), c = Math.min(n, Math.max(0, x.c | 0));
    const k = "k_" + String(x.t).replace(/[^A-Za-z0-9]+/g, "_").slice(0, 50);
    up[`agg.${k}.t`] = String(x.t).slice(0, 80);
    up[`agg.${k}.c`] = FieldValue.increment(c);
    up[`agg.${k}.n`] = FieldValue.increment(n);
  });
  return admin.firestore().doc(`teamMocks/${e.params.mockId}`).update(up);
});
