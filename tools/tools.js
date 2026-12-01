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

  // ---------------- Images -> PDF (A4) ----------------
  $("imagePdfBtn").onclick = async () => {
    try {
      const files = [...$("imagePdfFiles").files];
      if (!files.length) throw Error("Image select karein.");
      const { PDFDocument } = await loadPdf(), pdf = await PDFDocument.create();
      const A4 = [595.28, 841.89], MARGIN = 24;
      for (const f of files) {
        const src = await decodeImage(f), { w, h } = dims(src);
        const k0 = Math.min(1, 2400 / Math.max(w, h));
        const c = paint(src, Math.max(1, Math.round(w * k0)), Math.max(1, Math.round(h * k0)), true);
        if (src.close) src.close();
        const blob = await toBlob(c, "image/jpeg", 0.9);
        if (!blob) throw Error("Image process nahi hui: " + f.name);
        const im = await pdf.embedJpg(await blob.arrayBuffer());
        const [pw, ph] = w > h ? [A4[1], A4[0]] : A4;
        const k = Math.min((pw - 2 * MARGIN) / im.width, (ph - 2 * MARGIN) / im.height);
        const dw = im.width * k, dh = im.height * k;
        pdf.addPage([pw, ph]).drawImage(im, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }
      download(new Blob([await pdf.save()], { type: "application/pdf" }), "vikka-images.pdf");
      say("imgPdfResult", "Images ka PDF ban gaya.");
    } catch (e) { say("imgPdfResult", e.message || "Image PDF nahi bana."); }
  };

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
