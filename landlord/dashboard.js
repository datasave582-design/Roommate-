// landlord/dashboard.js — PG / Hostel / Makan Malik portal.
// Flow: (feature ON) register property → Vikka Team issues a unique code → Room Admins connect with that code.
import { ROOT_PATH } from "../js/firebase-config.js";
import { requireAuth, logoutUser } from "../js/auth.js";
import { escapeHtml, formatDate, showToast, friendlyError, withLoading, validateMobile } from "../js/common.js";
import { mountAds } from "../js/ads.js";
import { bindHelpButton } from "../js/support.js";
import { mountCableBanner } from "../js/cable.js";
import { mountReferCard } from "../js/refer.js";
import { TYPE_LABEL, listenFeatures, createProperty, listenMyProperty, listenLinksForOwner } from "../js/property-data.js";

const $ = (id) => document.getElementById(id);
let user = null, profile = null;
let features = null, property = undefined, propErr = false, links = [];

requireAuth({
  expectedRole: "landlord",
  onReady: (u, p) => {
    user = u; profile = p;
    $("spPhone").value = p.phone || "";
    mountAds($("adSlot"), "landlord");
    mountCableBanner($("cableBanner"), u, p);
    mountReferCard($("referCard"), u, p);   // 5 dost refer = free cable
    listenFeatures((f) => { features = f; render(); });
    listenMyProperty(u.uid, (prop, err) => { property = prop; propErr = !!err; render(); });
    listenLinksForOwner(u.uid, (l) => { links = l; render(); });
  }
});

bindHelpButton($("helpBtn"), () => ({ user, profile }));

function show(view) {
  $("loader").classList.add("hidden");
  $("view-off").classList.toggle("hidden", view !== "off");
  $("setupOverlay").classList.toggle("hidden", view !== "setup");
  $("app").classList.toggle("hidden", view !== "app");
}

function render() {
  if (features === null || property === undefined) return;       // still loading
  if (!property) { show(features.landlordEnabled ? "setup" : "off"); return; }
  show("app");
  $("offBanner").classList.toggle("hidden", features.landlordEnabled);
  $("greetText").textContent = "Hello, " + (user.displayName || "Makan Malik") + " 👋";
  $("propNameText").textContent = property.name;
  $("typePill").textContent = TYPE_LABEL[property.propertyType] || "";

  if (property.code) {
    $("codeBox").innerHTML = `<div class="row"><div style="font-size:1.5rem;font-weight:800;letter-spacing:1px;">${escapeHtml(property.code)}</div>
      <div style="display:flex;gap:4px;"><button class="btn-text" id="copyCode">Copy</button><button class="btn-text" id="shareCode">WhatsApp</button></div></div>`;
    $("copyCode").onclick = () => navigator.clipboard.writeText(property.code).then(() => showToast("Code copy ho gaya."));
    $("shareCode").onclick = () => {
      const msg = `${property.name} (${TYPE_LABEL[property.propertyType]}) se connect karne ke liye Vikka Studies app me Room Admin se login karo, More tab me ye code daalo: ${property.code}\nApp: ${ROOT_PATH}`;
      window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank", "noopener");
    };
  } else {
    $("codeBox").innerHTML = `<div class="empty-state"><div class="emoji">⏳</div><div style="font-weight:600;color:var(--text);margin-bottom:4px;">Code ka intezaar hai</div>
      <div>Vikka Team aapka registration dekh kar alag code banayegi. Code bante hi yahan dikhega.</div></div>`;
  }

  $("linkCount").textContent = links.length ? `(${links.length})` : "";
  $("linksList").innerHTML = links.length ? links.map((l) => `
    <div class="person-row">
      <div style="min-width:0;"><div class="person-name">${escapeHtml(l.roomName || "Room")} <span class="person-meta">${escapeHtml(l.flatNumber || "")}</span></div>
      <div class="person-meta">Room Admin: ${escapeHtml(l.adminName || "—")} · ${escapeHtml(l.adminPhone || "")}</div>
      <div class="person-meta">Connected ${l.connectedAt ? formatDate(l.connectedAt) : ""}</div></div>
      <span class="pill pill-green">Connected</span>
    </div>`).join("") : `<div class="empty-state"><div class="emoji">🔗</div>Abhi koi Room Admin connect nahi hua.${property.code ? " Apna code share karo." : ""}</div>`;
}

// ---- Setup form ----
let selType = "pg";
document.querySelectorAll("#typeChips .chip").forEach((c) => c.addEventListener("click", () => {
  document.querySelectorAll("#typeChips .chip").forEach((x) => x.classList.remove("active"));
  c.classList.add("active"); selType = c.dataset.type;
}));
$("setupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const phone = $("spPhone").value.trim();
  if (!validateMobile(phone)) return showToast("10 digit mobile number daalo.");
  await withLoading($("spBtn"), async () => {
    try {
      await createProperty(user.uid, {
        propertyType: selType, name: $("spName").value.trim(), phone,
        address: $("spAddress").value.trim(), city: $("spCity").value.trim(),
        totalRooms: Number($("spRooms").value) || 0
      });
      showToast("Register ho gaya. Vikka Team code banayegi.");
    } catch (err) { showToast(friendlyError(err)); }
  })();
});

// ---- Logout ----
const askLogout = () => $("confirmOverlay").classList.remove("hidden");
["logoutBtn", "offLogout", "setupLogout"].forEach((id) => $(id).addEventListener("click", askLogout));
$("confirmCancel").addEventListener("click", () => $("confirmOverlay").classList.add("hidden"));
$("confirmOk").addEventListener("click", async () => { await logoutUser(); window.location.href = ROOT_PATH + "index.html"; });
