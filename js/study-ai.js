// study-ai.js — calls the secure Cloud Function (Claude API key never reaches the browser)
import { app } from "./firebase-config.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js";
const call = httpsCallable(getFunctions(app), "studyAI", { timeout: 120000 });
export async function askAI(payload) { return (await call(payload)).data; }
