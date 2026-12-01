// Vikka Studies branding sync. Team logo changes are stored in appConfig/branding.
import { db } from "./firebase-config.js";
import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

document.title = document.title.includes("|") ? document.title : "Vikka Studies";
const applyIcon = (href) => {
  document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]').forEach((el) => el.remove());
  const icon = document.createElement("link");
  icon.rel = "icon"; icon.href = href; icon.type = href.startsWith("data:") ? "image/jpeg" : "image/png";
  document.head.appendChild(icon);
  const apple = document.createElement("link");
  apple.rel = "apple-touch-icon"; apple.href = href;
  document.head.appendChild(apple);
};
const defaultIcon = new URL("../icon-192.png", import.meta.url).href;
applyIcon(defaultIcon);
try {
  onSnapshot(doc(db, "appConfig", "branding"), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    applyIcon(data.logoData || defaultIcon);
    document.querySelectorAll("[data-vikka-logo]").forEach((img) => { img.src = data.logoData || defaultIcon; });
  }, () => {});
} catch (_) { /* branding is optional; app continues with default icon */ }
