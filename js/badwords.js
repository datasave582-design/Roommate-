// badwords.js — galat / gandi bhasha (gaali) rokne ka filter.
// Chat, shikayat/help, naam jaise jagah par use hota hai. Naye shabd jodne ho to neeche ki lists me add karo.
//
// Kaise pakadta hai:
//  • Chhote-bade akshar, 0→o 1→i 3→e 4→a 5→s 7→t @→a $→s jaisi chaalbaazi, dots/spaces ("m a d a r c h o d"),
//    lambe akshar ("fuuuck") — sab normalize hoke match hote hain.
//  • STRONG: lamba aur saaf gaali — kahin bhi mile to block (spaces hata kar).
//  • TOKENS: chhote / do-matlab wale shabd — sirf poora alag shabd ho tab block (taaki normal shabd na kategorein).
// Note: ye browser-side filter hai (asli users ke liye). Server par bhi rokna ho to Cloud Function lagani padegi.

export const BAD_MSG = "Galat shabd ka prayog mana hai 🙏 Kripya izzat se likho.";

const STRONG = [
  // Hindi / Hinglish
  "madarchod", "madrchod", "maderchod", "madarchd", "behenchod", "bhenchod", "benchod", "behnchod", "bhosdi", "bhosdike", "bhosad",
  "chutiya", "chutiye", "chutia", "gandu", "gaandu", "haramzada", "haramzade", "haramkhor", "bhadwa", "bhadwe", "bhadve",
  "lundfakir", "randwa", "kuttekamine", "tmkc", "bhosdk",
  // English
  "fuck", "bitch", "bastard", "asshole", "motherfucker", "nigger", "dickhead"
];
const TOKENS = [
  "bsdk", "bkl", "mkc", "lund", "lauda", "lode", "lavda", "gaand", "randi", "raand", "chut", "chodu", "choutiya",
  "harami", "kamina", "kamine", "kutiya",
  "dick", "cunt", "slut", "whore", "pussy", "shit", "fck", "fuk", "fuc"
]; // 'gand', 'rand', 'mc', 'bc' jaise do-matlab wale shabd jaan-boojh kar nahi rakhe (normal use me aate hain)
// Devanagari (hindi me likhi gaaliyan) — nukta/chandrabindu hata kar match
const DEVA = ["मादरचोद", "बहनचोद", "भोसडी", "भोसडीके", "चूतिया", "चुतिया", "गांडू", "गाण्डू", "हरामी", "हरामजादा", "हरामखोर", "रंडी", "रांड", "लौडा", "लौडे", "कमीना", "कुतिया", "भड़वा", "भडवा"];

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "|": "i" };
const squeeze = (s) => s.replace(/(.)\1+/g, "$1");
function latin(text) {
  let t = String(text || "").normalize("NFKD").replace(/[̀-ͯ​-‏⁠﻿]/g, "").toLowerCase();
  t = t.replace(/[0134577@$!|]/g, (c) => LEET[c] || c);
  return t;
}
function deva(text) {
  return String(text || "").normalize("NFC").replace(/[़​-‏]/g, "").replace(/ँ/g, "ं").replace(/ाँ/g, "ा");
}

const STRONG_SQ = STRONG.map((w) => ({ w, sq: squeeze(w) }));
const TOKEN_SQ = new Set(TOKENS.map(squeeze));
const DEVA_N = DEVA.map((w) => ({ w, n: deva(w) }));

/** Pehla galat shabd jo mile wo return karta hai (ya null agar text saaf hai). */
export function findBadWord(text) {
  if (!text) return null;
  const lat = latin(text);
  const words = lat.split(/[^a-z]+/).filter(Boolean).map(squeeze);
  for (const w of words) if (TOKEN_SQ.has(w)) return w;
  // spaces/dots hata kar (m.a.d.a.r c.h.o.d) — sirf tab jab akshar alag-alag likhe hon
  const collapsed = squeeze(lat.replace(/[^a-z]/g, ""));
  for (const { w, sq } of STRONG_SQ) if (collapsed.includes(sq)) return w;
  const dv = deva(text);
  for (const { w, n } of DEVA_N) if (dv.includes(n)) return w;
  return null;
}

export const isClean = (text) => findBadWord(text) === null;

/** Saaf nahi to readable error (friendlyError isko dikha deta hai) phenkta hai. */
export function assertClean(text) {
  if (findBadWord(text)) { const e = new Error("bad-word"); e.userMessage = BAD_MSG; throw e; }
  return text;
}
