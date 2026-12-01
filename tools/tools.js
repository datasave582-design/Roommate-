// Vikka Student Tools — sab kuch browser me, device par hi process hota hai.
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
  // Local (India) date as yyyy-mm-dd. toISOString() is UTC and shows "yesterday" between 12:00-5:30 AM IST.
  const todayLocal = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  const dims = (im) => ({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
  // Decodes any browser-supported image (JPG/PNG/WebP...) with the camera's rotation (EXIF) already applied.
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

  // ---------------- PDF: merge ----------------
  $("mergeBtn").onclick = async () => {
    try {
      const files = [...$("mergeFiles").files];
      if (files.length < 2) throw Error("Kam se kam 2 PDF select karein.");
      const { PDFDocument } = await loadPdf(), out = await PDFDocument.create();
      for (const f of files) {
        const src = await PDFDocument.load(await f.arrayBuffer());
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach((p) => out.addPage(p));
      }
      download(new Blob([await out.save()], { type: "application/pdf" }), "vikka-merged.pdf");
      say("pdfResult", "Merged PDF download ho gayi.");
    } catch (e) { say("pdfResult", e.message || "PDF merge nahi ho paya."); }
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
      const out = await PDFDocument.create(), pages = await out.copyPages(src, ids);
      pages.forEach((p) => out.addPage(p));
      download(new Blob([await out.save()], { type: "application/pdf" }), "vikka-pages.pdf");
      say("pdfResult", "Selected pages download ho gaye.");
    } catch (e) { say("pdfResult", e.message || "PDF split nahi ho paya."); }
  };

  // ---------------- Images -> PDF (A4, seedhi photo, chhoti file) ----------------
  $("imagePdfBtn").onclick = async () => {
    try {
      const files = [...$("imagePdfFiles").files];
      if (!files.length) throw Error("Image select karein.");
      const { PDFDocument } = await loadPdf(), pdf = await PDFDocument.create();
      const A4 = [595.28, 841.89], MARGIN = 24;
      for (const f of files) {
        const src = await decodeImage(f), { w, h } = dims(src);
        // Re-draw through a canvas: applies phone-camera rotation, accepts WebP etc., and shrinks 12MP photos.
        const k0 = Math.min(1, 2400 / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * k0)), ch = Math.max(1, Math.round(h * k0));
        const c = document.createElement("canvas"); c.width = cw; c.height = ch;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(src, 0, 0, cw, ch);
        if (src.close) src.close();
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
        if (!blob) throw Error("Image process nahi hui: " + f.name);
        const img = await pdf.embedJpg(await blob.arrayBuffer());
        const [pw, ph] = w > h ? [A4[1], A4[0]] : A4;           // landscape photo -> landscape page
        const k = Math.min((pw - 2 * MARGIN) / img.width, (ph - 2 * MARGIN) / img.height);
        const dw = img.width * k, dh = img.height * k;
        pdf.addPage([pw, ph]).drawImage(img, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }
      download(new Blob([await pdf.save()], { type: "application/pdf" }), "vikka-images.pdf");
      say("pdfResult", "Images ka PDF ban gaya.");
    } catch (e) { say("pdfResult", e.message || "Image PDF nahi bana."); }
  };

  // ---------------- Image resize / compress ----------------
  let sourceImage = null, maxTargetKB = 0;
  $("imageFile").onchange = () => {
    const f = $("imageFile").files[0];
    if (!f) return;
    const u = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      sourceImage = im;
      $("imagePreview").src = u;
      $("imagePreview").classList.remove("hidden");
      $("imgWidth").value = im.naturalWidth;
      $("imgHeight").value = im.naturalHeight;
      say("imageResult", `Original: ${im.naturalWidth} × ${im.naturalHeight}px · ${(f.size / 1024).toFixed(1)} KB`);
    };
    im.onerror = () => say("imageResult", "Image open nahi hui.");
    im.src = u;
  };

  function resizeImage(w, h, quality, format, maxKB) {
    return new Promise((resolve, reject) => {
      if (!sourceImage) return reject(Error("Pehle image select karein."));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (format === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(sourceImage, 0, 0, w, h);
      let q = quality;
      const tryBlob = () => canvas.toBlob((b) => {
        if (!b) return reject(Error("Image process nahi hui."));
        // Only JPEG honours "quality"; for PNG retrying would produce the same file again.
        if (format === "image/jpeg" && maxKB && b.size > maxKB * 1024 && q > 0.25) { q = Math.max(0.25, q - 0.08); tryBlob(); }
        else resolve(b);
      }, format, q);
      tryBlob();
    });
  }

  $("resizeBtn").onclick = async () => {
    try {
      if (!sourceImage) throw Error("Pehle image select karein.");
      const w = Math.round(+$("imgWidth").value), hIn = Math.round(+$("imgHeight").value);
      if (!(w >= 1 && w <= 10000)) throw Error("Width 1 se 10000 px ke beech daalein.");
      const h = hIn >= 1 ? hIn : Math.round(sourceImage.naturalHeight * w / sourceImage.naturalWidth);
      if (!(h >= 1 && h <= 10000)) throw Error("Height 1 se 10000 px ke beech daalein.");
      const fmt = $("imgFormat").value;
      const blob = await resizeImage(w, h, +$("imgQuality").value, fmt, maxTargetKB);
      download(blob, "vikka-resized." + (fmt === "image/png" ? "png" : "jpg"));
      let msg = `Ready: ${w} × ${h}px · ${(blob.size / 1024).toFixed(1)} KB`;
      if (maxTargetKB && blob.size > maxTargetKB * 1024) {
        msg += fmt === "image/png"
          ? ` ⚠ Target ${maxTargetKB} KB se zyada hai. PNG ka size kam nahi hota — JPG chuno.`
          : ` ⚠ Target ${maxTargetKB} KB se zyada hai. Itne pixel par isse kam nahi ho paya; form me KB limit dobara check karein.`;
      }
      say("imageResult", msg);
    } catch (e) { say("imageResult", e.message); }
  };

  $("examApply").onclick = () => {
    const w = +$("examW").value, h = +$("examH").value, kb = +$("examKB").value;
    if (!w || !h) return say("examMsg", "Width aur height daalein.");
    $("imgWidth").value = w;
    $("imgHeight").value = h;
    maxTargetKB = kb > 0 ? kb : 0;
    if (kb > 0) $("imgQuality").value = "0.55";
    say("examMsg", `Settings apply: ${w} × ${h}px${kb ? ` · target ${kb} KB (quality best-effort)` : ""}. Resize section me image select karke download karein.`);
  };

  // ---------------- Calculators ----------------
  $("percentBtn").onclick = () => {
    const p = +$("part").value, t = +$("whole").value;
    if (!($("part").value !== "" && t > 0 && p >= 0)) return say("percentResult", "Valid marks daalein.");
    if (p > t) return say("percentResult", "Obtained marks total marks se zyada nahi ho sakte.");
    say("percentResult", `${(p / t * 100).toFixed(2)}%`);
  };

  // Years / months / days between DOB and "as on" date. The month is added to the DOB first
  // (31 Jan + 1 month = 28 Feb), so days can never come out negative.
  const addMonths = (d, n) => {
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    t.setDate(Math.min(d.getDate(), last));
    return t;
  };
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
})();
