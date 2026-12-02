// Vikka Student Tools — sab kuch browser me, device par hi process hota hai (Firebase ka koi use nahi).
(() => {
  const $ = (id) => document.getElementById(id);
  const say = (id, msg) => { $(id).textContent = msg; };
  const download = (blob, name) => {
    const u = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = u; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  };
  const loadPdf = async () => {
    if (!window.PDFLib) throw Error("PDF library load nahi hui. Internet check karke page reload karein.");
    return window.PDFLib;
  };
  const todayLocal = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  const dims = (im) => ({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
  const kbText = (b) => (b.size / 1024).toFixed(1) + " KB";
  // Decodes any image with camera rotation (EXIF) applied.
  const decodeImage = async (file) => {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { /* fall back */ }
    }
    return new Promise((resolve, reject) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); resolve(im); };
      im.onerror = () => { URL.revokeObjectURL(u); reject(Error("Image open nahi hui: " + file.name)); };
      im.src = u;
    });
  };
  const toBlob = (c, t, q) => new Promise((r) => c.toBlob(r, t, q));
  const paint = (src, w, h, jpg, after) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    if (jpg) { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); }
    x.drawImage(src, 0, 0, w, h);
    if (after) after(x, w, h);
    return c;
  };

  // Seedha KB target: JPEG quality par binary search. shrink=true ho to zarurat par pixel bhi ghatata hai.
  // Return {blob, w, h, ok}  (ok=false: itne pixel par KB limit nahi mil payi)
  async function fitToKB(src, w, h, fmt, kb, shrink, after) {
    let cw = w, ch = h;
    for (let i = 0; i < 14; i++) {
      const jpg = fmt === "image/jpeg", c = paint(src, cw, ch, jpg, after);
      if (!kb || !jpg) return { blob: await toBlob(c, fmt, 0.92), w: cw, h: ch, ok: true };
      const lim = kb * 1024;
      let b = await toBlob(c, fmt, 0.95);
      if (b.size <= lim) return { blob: b, w: cw, h: ch, ok: true };
      let lo = 0.05, hi = 0.95, best = null;
      for (let k = 0; k < 8; k++) {
        const m = (lo + hi) / 2; b = await toBlob(c, fmt, m);
        if (b.size <= lim) { best = b; lo = m; } else hi = m;
      }
      if (best) return { blob: best, w: cw, h: ch, ok: true };
      if (!shrink || cw < 24 || ch < 24) return { blob: await toBlob(c, fmt, 0.05), w: cw, h: ch, ok: false };
      cw = Math.round(cw * 0.85); ch = Math.round(ch * 0.85);
    }
    return { blob: await toBlob(paint(src, cw, ch, true, after), "image/jpeg", 0.05), w: cw, h: ch, ok: false };
  }
  const warn = (r, kb) => r.ok ? "" : ` ⚠ ${kb} KB se kam nahi ho paya (is pixel size par). Size thoda chhota rakho.`;

  // ---------------- Image resize / compress ----------------
  let img = null;
  $("imageFile").onchange = async () => {
    const f = $("imageFile").files[0]; if (!f) return;
    try {
      img = await decodeImage(f);
      const { w, h } = dims(img);
      $("imagePreview").src = URL.createObjectURL(f); $("imagePreview").classList.remove("hidden");
      $("imgWidth").value = w; $("imgHeight").value = h;
      say("imageResult", `Original: ${w} × ${h}px · ${(f.size / 1024).toFixed(1)} KB`);
    } catch (e) { say("imageResult", e.message); }
  };
  $("imgWidth").oninput = () => { if (img && $("imgLock").checked && +$("imgWidth").value > 0) $("imgHeight").value = Math.round(dims(img).h * $("imgWidth").value / dims(img).w); };
  $("imgHeight").oninput = () => { if (img && $("imgLock").checked && +$("imgHeight").value > 0) $("imgWidth").value = Math.round(dims(img).w * $("imgHeight").value / dims(img).h); };
  $("resizeBtn").onclick = async () => {
    try {
      if (!img) throw Error("Pehle image select karein.");
      const w = Math.round(+$("imgWidth").value), hIn = Math.round(+$("imgHeight").value);
      if (!(w >= 1 && w <= 10000)) throw Error("Width 1 se 10000 px ke beech daalein.");
      const h = hIn >= 1 ? hIn : Math.round(dims(img).h * w / dims(img).w);
      if (!(h >= 1 && h <= 10000)) throw Error("Height 1 se 10000 px ke beech daalein.");
      const kb = +$("imgKB").value, fmt = kb ? "image/jpeg" : $("imgFormat").value;
      say("imageResult", "Ho raha hai…");
      const r = await fitToKB(img, w, h, fmt, kb, true);
      download(r.blob, "vikka-resized." + (fmt === "image/png" ? "png" : "jpg"));
      say("imageResult", `Ready: ${r.w} × ${r.h}px · ${kbText(r.blob)}` + (kb ? ` (target ${kb} KB)` : "") + warn(r, kb));
    } catch (e) { say("imageResult", e.message); }
  };

  // ---------------- Exam photo / signature (exact pixels + KB) ----------------
  $("examPreset").onchange = () => {
    const v = $("examPreset").value; if (!v) return;
    const [w, h] = v.split("x"); $("examW").value = w; $("examH").value = h;
  };
  $("examApply").onclick = async () => {
    try {
      const f = $("examFile").files[0], w = Math.round(+$("examW").value), h = Math.round(+$("examH").value), kb = +$("examKB").value;
      if (!f) throw Error("Pehle photo / signature chuno.");
      if (!(w >= 1 && h >= 1 && w <= 10000 && h <= 10000)) throw Error("Width aur height daalein.");
      const src = await decodeImage(f);
      const r = await fitToKB(src, w, h, "image/jpeg", kb, false);
      if (src.close) src.close();
      download(r.blob, "vikka-exam-photo.jpg");
      say("examMsg", `Ready: ${r.w} × ${r.h}px · ${kbText(r.blob)}` + (kb ? ` (limit ${kb} KB)` : "") + warn(r, kb));
    } catch (e) { say("examMsg", e.message); }
  };

  // ---------------- Photo + name + date strip ----------------
  $("stripDate").value = todayLocal();
  $("stripBtn").onclick = async () => {
    try {
      const f = $("stripFile").files[0], name = $("stripName").value.trim(), kb = +$("stripKB").value;
      if (!f) throw Error("Pehle photo chuno.");
      if (!name) throw Error("Naam likho.");
      const d = ($("stripDate").value || todayLocal()).split("-").reverse().join("/");
      const src = await decodeImage(f), W = 300, PH = 360, SH = 64;
      const after = (x) => {
        x.fillStyle = "#fff"; x.fillRect(0, PH, W, SH);
        x.fillStyle = "#000"; x.textAlign = "center"; x.textBaseline = "middle";
        x.font = "bold 22px Arial"; x.fillText(name.toUpperCase().slice(0, 28), W / 2, PH + 22, W - 12);
        x.font = "18px Arial"; x.fillText("Date: " + d, W / 2, PH + 47);
      };
      const wrap = { width: W, height: PH, naturalWidth: W, naturalHeight: PH };
      // Photo ko W×PH me bharo (center crop), neeche strip.
      const s = Math.max(W / dims(src).w, PH / dims(src).h), sw = W / s, sh = PH / s;
      const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = PH;
      tmp.getContext("2d").drawImage(src, (dims(src).w - sw) / 2, (dims(src).h - sh) / 2, sw, sh, 0, 0, W, PH);
      void wrap;
      const r = await fitToKB(tmp, W, PH + SH, "image/jpeg", kb, false, (x) => after(x));
      if (src.close) src.close();
      download(r.blob, "vikka-photo-strip.jpg");
      say("stripMsg", `Ready: ${r.w} × ${r.h}px · ${kbText(r.blob)}` + warn(r, kb));
    } catch (e) { say("stripMsg", e.message); }
  };

  // ---------------- PDF: merge ----------------
  $("mergeBtn").onclick = async () => {
    try {
      const files = [...$("mergeFiles").files];
      if (files.length < 2) throw Error("Kam se kam 2 PDF select karein.");
      const { PDFDocument } = await loadPdf(), out = await PDFDocument.create();
      for (const f of files) {
        const src = await PDFDocument.load(await f.arrayBuffer());
        (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
      }
      download(new Blob([await out.save()], { type: "application/pdf" }), "vikka-merged.pdf");
      say("mergeResult", "Merged PDF download ho gayi.");
    } catch (e) { say("mergeResult", e.message || "PDF merge nahi ho paya."); }
  };

  // ---------------- PDF: split ----------------
  $("splitBtn").onclick = async () => {
    try {
      const f = $("splitFile").files[0], range = $("pageRange").value.trim();
      if (!f || !range) throw Error("PDF aur page range select karein.");
      const { PDFDocument } = await loadPdf(), src = await PDFDocument.load(await f.arrayBuffer()), ids = [];
      range.split(",").forEach((part) => {
        const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
        if (!m) throw Error("Page range format galat hai.");
        const a = +m[1], b = +(m[2] || m[1]);
        if (a < 1 || b < a || b > src.getPageCount()) throw Error("Page number PDF ke andar hona chahiye.");
        for (let i = a; i <= b; i++) if (!ids.includes(i - 1)) ids.push(i - 1);
      });
      const out = await PDFDocument.create();
      (await out.copyPages(src, ids)).forEach((p) => out.addPage(p));
      download(new Blob([await out.save()], { type: "application/pdf" }), "vikka-pages.pdf");
      say("splitResult", "Selected pages download ho gaye.");
    } catch (e) { say("splitResult", e.message || "PDF split nahi ho paya."); }
  };

  // ---------------- Scan to PDF (camera / gallery -> kone seedhe -> filter -> PDF) ----------------
  // Sab kuch browser me hota hai; photo kisi server par nahi jati.
  const SCAN_MAX_PAGES = 30, SCAN_SRC_SIDE = 2200;
  const pages = [];
  const fullCorners = (s) => [{ x: 0, y: 0 }, { x: s.width, y: 0 }, { x: s.width, y: s.height }, { x: 0, y: s.height }];
  const isFull = (q, s) => q.every((p, i) => Math.abs(p.x - [0, s.width, s.width, 0][i]) < 1.5 && Math.abs(p.y - [0, 0, s.height, s.height][i]) < 1.5);
  const GAMMA = (() => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = 255 * Math.pow(i / 255, 1.35); return t; })();

  // Perspective: output rectangle (W x H) ko source quad q=[tl,tr,br,bl] se bharo (bilinear sampling).
  function warp(src, q, W, H) {
    const [p0, p1, p2, p3] = q;
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
    const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
      a = p1.x - p0.x; b = p2.x - p1.x; c = p0.x; d = p1.y - p0.y; e = p2.y - p1.y; f = p0.y; g = h = 0;
    } else {
      const den = dx1 * dy2 - dx2 * dy1;
      if (Math.abs(den) < 1e-9) return null;
      g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
      a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + h * p3.x; c = p0.x;
      d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + h * p3.y; f = p0.y;
    }
    if (![a, b, c, d, e, f, g, h].every(Number.isFinite)) return null;
    const sw = src.width, sh = src.height, sd = src.getContext("2d").getImageData(0, 0, sw, sh).data;
    const out = document.createElement("canvas"); out.width = W; out.height = H;
    const oc = out.getContext("2d"), od = oc.createImageData(W, H), o = od.data;
    let k = 0;
    for (let j = 0; j < H; j++) {
      const t = (j + 0.5) / H;
      for (let i = 0; i < W; i++, k += 4) {
        const s = (i + 0.5) / W, den = g * s + h * t + 1;
        let x = (a * s + b * t + c) / den - 0.5, y = (d * s + e * t + f) / den - 0.5;
        if (x < 0) x = 0; else if (x > sw - 1) x = sw - 1;
        if (y < 0) y = 0; else if (y > sh - 1) y = sh - 1;
        const x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < sw ? x0 + 1 : x0, y1 = y0 + 1 < sh ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        o[k] = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
        o[k + 1] = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
        o[k + 2] = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
        o[k + 3] = 255;
      }
    }
    oc.putImageData(od, 0, 0);
    return out;
  }

  // Filters: orig | color (rang saaf) | doc (safed background, kaala text) | bw
  // Background roshni ka andaza chhote size se (dilate + smooth upscale) lagakar parchhai hataai jaati hai.
  function applyFilter(cv, mode) {
    if (mode === "orig") return;
    const w = cv.width, h = cv.height, n = w * h, ctx = cv.getContext("2d"), id = ctx.getImageData(0, 0, w, h), d = id.data;
    const sw = Math.max(4, Math.round(w / 12)), sh = Math.max(4, Math.round(h / 12));
    const sm = document.createElement("canvas"); sm.width = sw; sm.height = sh;
    const sx = sm.getContext("2d"); sx.imageSmoothingQuality = "high"; sx.drawImage(cv, 0, 0, sw, sh);
    const sd = sx.getImageData(0, 0, sw, sh), sg = new Uint8ClampedArray(sw * sh), dl = new Uint8ClampedArray(sw * sh);
    for (let i = 0; i < sw * sh; i++) sg[i] = (sd.data[i * 4] * 77 + sd.data[i * 4 + 1] * 150 + sd.data[i * 4 + 2] * 29) >> 8;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let m = 0;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(sh - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(sw - 1, x + 2); xx++) if (sg[yy * sw + xx] > m) m = sg[yy * sw + xx];
      dl[y * sw + x] = m;
    }
    for (let i = 0; i < sw * sh; i++) { sd.data[i * 4] = sd.data[i * 4 + 1] = sd.data[i * 4 + 2] = dl[i]; sd.data[i * 4 + 3] = 255; }
    sx.putImageData(sd, 0, 0);
    const bd = paint(sm, w, h, true).getContext("2d").getImageData(0, 0, w, h).data;
    for (let i = 0, k = 0; i < n; i++, k += 4) {
      const bg = bd[k] < 1 ? 1 : bd[k];
      if (mode === "color") {
        const f = 255 / bg;
        for (let j = 0; j < 3; j++) { const v = d[k + j] * f; d[k + j] = GAMMA[v > 255 ? 255 : v | 0]; }
      } else {
        const g = (d[k] * 77 + d[k + 1] * 150 + d[k + 2] * 29) >> 8, nr = g / bg;
        const v = mode === "bw" ? (nr < 0.8 ? 0 : 255) : 255 * Math.min(1, Math.max(0, (nr - 0.45) / 0.47));
        d[k] = d[k + 1] = d[k + 2] = v;
      }
    }
    ctx.putImageData(id, 0, 0);
  }

  // Ek page ko final canvas me badalta hai (kone seedhe + filter). maxSide = lambai ka limit (px).
  function renderPage(pg, maxSide) {
    const s = pg.src, q = pg.corners, dist = (p, r) => Math.hypot(p.x - r.x, p.y - r.y);
    let c = null;
    if (!isFull(q, s)) {
      let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
      const k = Math.min(1, maxSide / Math.max(W, H, 1));
      W = Math.max(8, Math.round(W * k)); H = Math.max(8, Math.round(H * k));
      c = warp(s, q, W, H);
    }
    if (!c) { const k = Math.min(1, maxSide / Math.max(s.width, s.height)); c = paint(s, Math.max(1, Math.round(s.width * k)), Math.max(1, Math.round(s.height * k)), true); }
    applyFilter(c, pg.filter);
    return c;
  }

  // ----- pages list -----
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= pages.length) return; [pages[i], pages[j]] = [pages[j], pages[i]]; renderList(); };
  function renderList() {
    const box = $("scanList"); box.innerHTML = "";
    $("scanClear").classList.toggle("hidden", !pages.length);
    if (!pages.length) { box.innerHTML = '<div class="muted">Abhi koi page nahi. Camera se khicho ya gallery se chuno.</div>'; return; }
    pages.forEach((pg, i) => {
      if (!pg.thumb) pg.thumb = renderPage(pg, 260);
      const card = document.createElement("div"); card.className = "scanpg";
      card.appendChild(pg.thumb);
      const lb = document.createElement("div"); lb.className = "muted"; lb.textContent = "Page " + (i + 1); card.appendChild(lb);
      const acts = document.createElement("div"); acts.className = "acts";
      [["◀", "Pehle le jao", () => move(i, -1)], ["▶", "Baad me le jao", () => move(i, 1)], ["✂️", "Kone / filter badlo", () => openEditor(pg)],
        ["🗑️", "Hatao", () => { pages.splice(i, 1); renderList(); }]].forEach(([t, title, fn]) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.title = title; b.setAttribute("aria-label", title); b.onclick = fn; acts.appendChild(b);
      });
      card.appendChild(acts); box.appendChild(card);
    });
  }
  async function addFiles(files, autoEdit) {
    const list = [...files];
    for (const f of list) {
      if (pages.length >= SCAN_MAX_PAGES) { say("imgPdfResult", `Ek PDF me maximum ${SCAN_MAX_PAGES} pages.`); break; }
      try {
        const bmp = await decodeImage(f), { w, h } = dims(bmp), k = Math.min(1, SCAN_SRC_SIDE / Math.max(w, h));
        const src = paint(bmp, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), true);
        if (bmp.close) bmp.close();
        const pg = { src, corners: fullCorners(src), filter: $("scanFilter").value, thumb: null };
        pages.push(pg);
        if (autoEdit && list.length === 1) { renderList(); openEditor(pg); }
      } catch (e) { say("imgPdfResult", e.message || "Image open nahi hui."); }
    }
    renderList();
  }
  $("scanCamBtn").onclick = () => $("scanCam").click();
  $("scanGalBtn").onclick = () => $("scanGal").click();
  $("scanCam").onchange = async () => { const f = $("scanCam").files; await addFiles(f, true); $("scanCam").value = ""; };
  $("scanGal").onchange = async () => { const f = $("scanGal").files; await addFiles(f, false); $("scanGal").value = ""; };
  $("scanClear").onclick = () => { if (confirm("Sab pages hata dein?")) { pages.length = 0; renderList(); say("imgPdfResult", ""); } };
  $("scanFilter").onchange = () => { pages.forEach((p) => { p.filter = $("scanFilter").value; p.thumb = null; }); renderList(); };

  // ----- editor (kone kheecho) -----
  const modal = $("scanModal"), cvE = $("scanCanvas"), stage = $("scanStage");
  let ed = null, drag = -1, geo = null;
  function openEditor(pg) {
    ed = { pg, src: pg.src, q: pg.corners.map((p) => ({ x: p.x, y: p.y })), filter: pg.filter, preview: false };
    modal.classList.remove("hidden"); document.body.style.overflow = "hidden";
    syncChips(); requestAnimationFrame(layout);
  }
  function closeEditor() { modal.classList.add("hidden"); document.body.style.overflow = ""; ed = null; drag = -1; }
  function syncChips() {
    modal.querySelectorAll("[data-f]").forEach((b) => b.classList.toggle("on", ed && b.dataset.f === ed.filter));
    $("scanPrev").classList.toggle("on", !!(ed && ed.preview));
  }
  function layout() {
    if (!ed) return;
    const dpr = window.devicePixelRatio || 1, cw = stage.clientWidth, ch = stage.clientHeight, s = ed.src;
    const k = Math.min((cw - 28) / s.width, (ch - 28) / s.height);
    geo = { k, ox: (cw - s.width * k) / 2, oy: (ch - s.height * k) / 2, cw, ch, dpr };
    cvE.width = Math.round(cw * dpr); cvE.height = Math.round(ch * dpr); cvE.style.width = cw + "px"; cvE.style.height = ch + "px";
    drawEd();
  }
  function drawEd() {
    if (!ed || !geo) return;
    const x = cvE.getContext("2d"), { k, ox, oy, cw, ch, dpr } = geo;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, cw, ch);
    if (ed.preview) {
      const r = renderPage({ src: ed.src, corners: ed.q, filter: ed.filter }, 1000), kk = Math.min((cw - 28) / r.width, (ch - 28) / r.height);
      x.drawImage(r, (cw - r.width * kk) / 2, (ch - r.height * kk) / 2, r.width * kk, r.height * kk);
      return;
    }
    x.drawImage(ed.src, ox, oy, ed.src.width * k, ed.src.height * k);
    const P = ed.q.map((p) => ({ x: ox + p.x * k, y: oy + p.y * k }));
    x.save(); x.fillStyle = "rgba(15,14,50,.55)"; x.beginPath(); x.rect(0, 0, cw, ch);
    x.moveTo(P[0].x, P[0].y); P.slice(1).forEach((p) => x.lineTo(p.x, p.y)); x.closePath(); x.fill("evenodd"); x.restore();
    x.lineWidth = 2.5; x.strokeStyle = "#5EA0FF"; x.beginPath(); x.moveTo(P[0].x, P[0].y); P.slice(1).forEach((p) => x.lineTo(p.x, p.y)); x.closePath(); x.stroke();
    P.forEach((p) => { x.beginPath(); x.arc(p.x, p.y, 13, 0, 7); x.fillStyle = "#fff"; x.fill(); x.lineWidth = 3; x.stroke(); });
  }
  const evPt = (e) => { const r = cvE.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cvE.onpointerdown = (e) => {
    if (!ed || ed.preview || !geo) return;
    const p = evPt(e); let best = -1, bd = 44;
    ed.q.forEach((c, i) => { const dd = Math.hypot(geo.ox + c.x * geo.k - p.x, geo.oy + c.y * geo.k - p.y); if (dd < bd) { bd = dd; best = i; } });
    drag = best; if (best >= 0) { try { cvE.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } }
  };
  cvE.onpointermove = (e) => {
    if (drag < 0 || !ed) return;
    const p = evPt(e), s = ed.src;
    ed.q[drag] = { x: Math.min(s.width, Math.max(0, (p.x - geo.ox) / geo.k)), y: Math.min(s.height, Math.max(0, (p.y - geo.oy) / geo.k)) };
    drawEd();
  };
  cvE.onpointerup = cvE.onpointercancel = () => { drag = -1; };
  modal.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { if (ed) { ed.filter = b.dataset.f; syncChips(); drawEd(); } });
  $("scanPrev").onclick = () => { if (ed) { ed.preview = !ed.preview; syncChips(); drawEd(); } };
  $("scanReset").onclick = () => { if (ed) { ed.q = fullCorners(ed.src); ed.preview = false; syncChips(); drawEd(); } };
  $("scanRot").onclick = () => {
    if (!ed) return;
    const s = ed.src, r = document.createElement("canvas"); r.width = s.height; r.height = s.width;
    const x = r.getContext("2d"); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(s, 0, 0);
    const m = ed.q.map((p) => ({ x: s.height - p.y, y: p.x })); ed.q = [m[3], m[0], m[1], m[2]]; ed.src = r; layout();   // 90° ghumne par kone ka order (tl,tr,br,bl) wahi rakho
  };
  $("scanCancel").onclick = closeEditor;
  $("scanDone").onclick = () => {
    if (!ed) return;
    Object.assign(ed.pg, { src: ed.src, corners: ed.q, filter: ed.filter, thumb: null });
    closeEditor(); renderList();
  };
  window.addEventListener("resize", layout);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ed) closeEditor(); });

  // ----- PDF banao -----
  $("scanMake").onclick = async () => {
    try {
      if (!pages.length) throw Error("Pehle kam se kam ek page jodo.");
      const kbT = +$("scanKB").value, { PDFDocument } = await loadPdf(), pdf = await PDFDocument.create();
      const A4 = [595.28, 841.89], MARGIN = 10;
      let bad = 0;
      for (let i = 0; i < pages.length; i++) {
        say("imgPdfResult", `PDF ban rahi hai… page ${i + 1}/${pages.length}`);
        await new Promise((r) => setTimeout(r, 30));
        const c = renderPage(pages[i], kbT ? 1800 : 2200);
        let blob;
        if (kbT) { const r = await fitToKB(c, c.width, c.height, "image/jpeg", Math.max(15, Math.floor((kbT - 3) / pages.length)), true); blob = r.blob; if (!r.ok) bad++; }
        else blob = await toBlob(c, "image/jpeg", 0.9);
        if (!blob) throw Error("Page process nahi hua: " + (i + 1));
        const im = await pdf.embedJpg(await blob.arrayBuffer());
        const [pw, ph] = im.width > im.height ? [A4[1], A4[0]] : A4;
        const k = Math.min((pw - 2 * MARGIN) / im.width, (ph - 2 * MARGIN) / im.height), dw = im.width * k, dh = im.height * k;
        pdf.addPage([pw, ph]).drawImage(im, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }
      const out = new Blob([await pdf.save()], { type: "application/pdf" });
      download(out, "vikka-scan.pdf");
      say("imgPdfResult", `Ready: ${pages.length} page · ${kbText(out)}` + (kbT ? ` (target ${kbT} KB)` : "") +
        ((kbT && out.size > kbT * 1024) || bad ? " ⚠ Target tak nahi pahunch paya. Target badhao ya pages kam karo." : ""));
    } catch (e) { say("imgPdfResult", e.message || "PDF nahi bani."); }
  };
  renderList();

  // ---------------- Calculators ----------------
  $("percentBtn").onclick = () => {
    const p = +$("part").value, t = +$("whole").value;
    if (!($("part").value !== "" && t > 0 && p >= 0)) return say("percentResult", "Valid marks daalein.");
    if (p > t) return say("percentResult", "Obtained marks total marks se zyada nahi ho sakte.");
    say("percentResult", `${(p / t * 100).toFixed(2)}%`);
  };
  const addMonths = (d, n) => {
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    t.setDate(Math.min(d.getDate(), last));
    return t;
  };
  $("asOn").value = todayLocal();
  $("ageBtn").onclick = () => {
    const d = new Date($("dob").value + "T00:00:00"), a = new Date(($("asOn").value || todayLocal()) + "T00:00:00");
    if (!Number.isFinite(d.getTime()) || !Number.isFinite(a.getTime()) || d > a) return say("ageResult", "Valid DOB aur As-on date daalein.");
    let months = (a.getFullYear() - d.getFullYear()) * 12 + (a.getMonth() - d.getMonth());
    if (a.getDate() < d.getDate()) months--;
    const days = Math.round((a - addMonths(d, months)) / 864e5);
    say("ageResult", `${Math.floor(months / 12)} saal, ${months % 12} mahine, ${days} din`);
  };
  $("marksBtn").onclick = () => {
    const c = +$("correct").value, w = +$("wrong").value, p = +$("positive").value, n = +$("negative").value;
    if ($("correct").value === "" || $("positive").value === "") return say("marksResult", "Sahi jawab aur har sahi jawab ke marks daalein.");
    if (c < 0 || w < 0 || p < 0 || n < 0) return say("marksResult", "Valid values daalein.");
    say("marksResult", `Final score: ${(c * p - w * n).toFixed(2)} marks`);
  };
  $("cgBtn").onclick = () => {
    const m = +$("cgMul").value, cg = $("cgIn").value, pc = $("pcIn").value;
    if (!(m > 0)) return say("cgResult", "Valid multiplier daalein.");
    if (cg !== "") { if (+cg < 0) return say("cgResult", "Valid CGPA daalein."); return say("cgResult", `CGPA ${(+cg)} = ${(+cg * m).toFixed(2)}%`); }
    if (pc !== "") { if (+pc < 0 || +pc > 100) return say("cgResult", "Percentage 0–100 ke beech daalein."); return say("cgResult", `${(+pc)}% = CGPA ${(+pc / m).toFixed(2)}`); }
    say("cgResult", "CGPA ya Percentage me se ek daalein.");
  };
})();
