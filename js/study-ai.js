// study-ai.js — calls the secure Cloud Function (Claude API key never reaches the browser)
import { app } from "./firebase-config.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js";
// Region functions/index.js ke REGION se match hona chahiye.
const call = httpsCallable(getFunctions(app, "us-central1"), "studyAI", { timeout: 170000 });
export async function askAI(payload) { return (await call(payload)).data; }
