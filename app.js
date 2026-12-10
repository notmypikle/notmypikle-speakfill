(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);

  // ---------- Settings / theme ----------
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem("sf_" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem("sf_" + k, JSON.stringify(v)); } catch (e) {} }
  };
  const mediaDark = window.matchMedia("(prefers-color-scheme: dark)");
  let themeMode = store.get("theme", "auto");
  let voicePrompts = store.get("voicePrompts", false);
  let textSize = store.get("textSize", "normal");
  let reduceMotion = store.get("reduceMotion", window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  let voiceLang = store.get("lang", "en-US");
  let voiceRate = store.get("rate", 1);
  let autoAdvance = store.get("autoAdvance", true);
  let dateFmt = store.get("dateFmt", "mdy");
  let remember = store.get("remember", false);

  function applyTheme() {
    const dark = themeMode === "dark" || (themeMode === "auto" && mediaDark.matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    markSeg("themeSeg", "themeOpt", themeMode);
  }
  function applyTextSize() {
    document.documentElement.setAttribute("data-textsize", textSize);
    markSeg("textSizeSeg", "sizeOpt", textSize);
  }
  function applyMotion() {
    document.body.classList.toggle("reduce-motion", reduceMotion);
    $("motionToggle").checked = reduceMotion;
  }
  function markSeg(id, attr, value) {
    document.querySelectorAll("#" + id + " button").forEach(b =>
      b.classList.toggle("on", b.dataset[attr] === String(value)));
  }
  function bindSeg(id, attr, cb) {
    document.querySelectorAll("#" + id + " button").forEach(b =>
      b.addEventListener("click", () => { cb(b.dataset[attr]); markSeg(id, attr, b.dataset[attr]); }));
  }

  mediaDark.addEventListener("change", applyTheme);
  bindSeg("themeSeg", "themeOpt", v => { themeMode = v; store.set("theme", v); applyTheme(); });
  bindSeg("textSizeSeg", "sizeOpt", v => { textSize = v; store.set("textSize", v); applyTextSize(); });
  bindSeg("rateSeg", "rateOpt", v => { voiceRate = parseFloat(v); store.set("rate", voiceRate); });
  bindSeg("dateFmtSeg", "datefmtOpt", v => { dateFmt = v; store.set("dateFmt", v); });
  $("motionToggle").addEventListener("change", e => { reduceMotion = e.target.checked; store.set("reduceMotion", reduceMotion); applyMotion(); });
  $("voicePromptToggle").checked = voicePrompts;
  $("voicePromptToggle").addEventListener("change", e => { voicePrompts = e.target.checked; store.set("voicePrompts", voicePrompts); });
  $("autoAdvanceToggle").checked = autoAdvance;
  $("autoAdvanceToggle").addEventListener("change", e => { autoAdvance = e.target.checked; store.set("autoAdvance", autoAdvance); });
  $("rememberToggle").checked = remember;
  $("rememberToggle").addEventListener("change", e => { remember = e.target.checked; store.set("remember", remember); });
  $("langSelect").value = voiceLang;
  $("langSelect").addEventListener("change", e => { voiceLang = e.target.value; store.set("lang", voiceLang); });
  $("clearDataBtn").addEventListener("click", () => {
    try { localStorage.removeItem("sf_profile"); } catch (e) {}
    toast("Saved answers cleared");
  });
  $("settingsBtn").addEventListener("click", () => $("settingsDialog").showModal());
  $("closeSettings").addEventListener("click", () => $("settingsDialog").close());
  applyTheme();
  applyTextSize();
  applyMotion();
  markSeg("rateSeg", "rateOpt", voiceRate);
  markSeg("dateFmtSeg", "datefmtOpt", dateFmt);

  // ---------- Helpers ----------
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 3200);
  }
  function showScreen(name) {
    document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
    $("screen-" + name).classList.add("active");
    window.scrollTo(0, 0);
  }
  function prettify(name) {
    let s = name.replace(/[_\-.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
    s = s.replace(/\b\w/g, c => c.toUpperCase());
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Labels come from arbitrary PDFs — strip anything that could phish via display or spoken TTS
  function sanitizeLabel(s) {
    s = s.replace(/[\x00-\x1f\x7f]/g, " ");
    s = s.replace(/https?:\/\/\S+|www\.\S+/gi, "");
    s = s.replace(/\d{6,}/g, "");
    s = s.replace(/\s+/g, " ").trim();
    return s.slice(0, 80) || "Field";
  }
  function maskValue(v) {
    if (v.length <= 2) return "••";
    return v[0] + "•••" + v.slice(-1);
  }
  // Strip hidden scripts/auto-actions from a source PDF before we hand the filled copy back
  function sanitizePdf(doc) {
    try {
      const { PDFName, PDFDict, PDFArray } = PDFLib;
      const catalog = doc.catalog;
      catalog.delete(PDFName.of("OpenAction"));
      catalog.delete(PDFName.of("AA"));
      const names = catalog.lookup(PDFName.of("Names"));
      if (names instanceof PDFDict) {
        names.delete(PDFName.of("JavaScript"));
        names.delete(PDFName.of("EmbeddedFiles"));
      }
      const acro = catalog.lookup(PDFName.of("AcroForm"));
      if (acro instanceof PDFDict) acro.delete(PDFName.of("XFA"));
      const badActions = new Set(["JavaScript", "Launch", "SubmitForm", "ImportData", "GoToR"]);
      doc.getPages().forEach(p => {
        const annots = p.node.lookup(PDFName.of("Annots"));
        if (!(annots instanceof PDFArray)) return;
        for (let i = 0; i < annots.size(); i++) {
          const a = annots.lookup(i);
          if (!(a instanceof PDFDict)) continue;
          a.delete(PDFName.of("AA"));
          const act = a.lookup(PDFName.of("A"));
          if (act instanceof PDFDict) {
            const s = act.lookup(PDFName.of("S"));
            if (s && badActions.has(s.toString().replace("/", ""))) a.delete(PDFName.of("A"));
          }
        }
      });
    } catch (e) { /* sanitization is best-effort; failure never blocks the user */ }
  }
  function speak(text) {
    if (!voicePrompts || !("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = voiceRate;
    u.lang = voiceLang;
    speechSynthesis.speak(u);
  }

  // ---------- PDF handling ----------
  const { PDFDocument, StandardFonts, PDFTextField, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, rgb } = PDFLib;
  let pdfBytes = null, pdfDoc = null, fields = [], current = 0;
  const answers = Object.create(null); // null-prototype: PDF field names are attacker-controlled
  const savedMatches = new Map(); // remembered answers surface only with explicit per-field consent
  const PROFILE_TTL = 30 * 24 * 3600 * 1000;
  const sharedOrigin = /(^|\.)(githack|githubusercontent)\.com$/.test(location.hostname);

  async function makeDemoPdf() {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([612, 792]);
    page.drawText("Demo Medical Intake Form", { x: 50, y: 740, size: 20, font: bold, color: rgb(0.2, 0.2, 0.45) });
    page.drawText("SpeakFill demo — fill me with your voice!", { x: 50, y: 718, size: 11, font, color: rgb(0.45, 0.45, 0.5) });
    const form = doc.getForm();
    const defs = [
      ["full_name", "Full name"],
      ["date_of_birth", "Date of birth"],
      ["phone_number", "Phone number"],
      ["email", "Email"],
      ["home_address", "Home address"],
      ["emergency_contact", "Emergency contact"],
      ["allergies", "Allergies"]
    ];
    let y = 660;
    defs.forEach(([key, label]) => {
      page.drawText(label, { x: 50, y: y + 26, size: 10, font: bold, color: rgb(0.25, 0.25, 0.3) });
      const f = form.createTextField("demo." + key);
      f.addToPage(page, { x: 50, y: y, width: 500, height: 22, borderWidth: 1,
        borderColor: rgb(0.7, 0.7, 0.75), backgroundColor: rgb(0.98, 0.98, 1) });
      y -= 64;
    });
    return doc.save();
  }

  async function loadPdf(bytes) {
    pdfBytes = bytes;
    pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const form = pdfDoc.getForm();
    const raw = form.getFields();
    fields = raw.map(f => {
      let type = "text", options = null;
      if (f instanceof PDFCheckBox) type = "checkbox";
      else if (f instanceof PDFDropdown) { type = "dropdown"; options = f.getOptions(); }
      else if (f instanceof PDFOptionList) { type = "dropdown"; options = f.getOptions(); }
      else if (f instanceof PDFRadioGroup) { type = "radio"; options = f.getOptions(); }
      else if (!(f instanceof PDFTextField)) type = "other";
      return { ref: f, name: f.getName(), label: sanitizeLabel(prettify(f.getName().replace(/^demo[._-]/i, ""))), type, options };
    }).filter(f => f.type === "text" || f.type === "checkbox");
    savedMatches.clear();
    if (remember && !sharedOrigin) {
      const prof = store.get("profile", null);
      if (prof && prof.t && prof.data && (Date.now() - prof.t) < PROFILE_TTL) {
        fields.forEach(f => { if (prof.data[f.name]) savedMatches.set(f.name, prof.data[f.name]); });
      } else if (prof) {
        try { localStorage.removeItem("sf_profile"); } catch (e) {}
      }
    }
    return fields.length;
  }

  // ---------- Voice flow ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recog = null, listening = false, pendingValue = "";
  let lastTranscript = "", gotFinal = false, silenceTimer = null;

  function hintFor(field) {
    if (field.type === "checkbox") return "Say “yes” or “no”";
    const n = field.name.toLowerCase();
    if (n.includes("date") || n.includes("dob") || n.includes("birth")) return "e.g. “March third, nineteen seventy-two”";
    if (n.includes("email")) return "Say it slowly, e.g. “jane dot doe at gmail dot com”";
    if (n.includes("phone")) return "Say the digits, pauses are fine";
    return "";
  }

  function normalizeSpoken(text, field) {
    let v = text.trim();
    const n = field.name.toLowerCase();
    if (field.type === "checkbox") {
      return /^(yes|yeah|yep|sure|true|check)/i.test(v) ? "yes" : "no";
    }
    if (n.includes("date") || n.includes("dob") || n.includes("birth")) {
      const t = Date.parse(v);
      if (!isNaN(t)) {
        const d = new Date(t);
        const dd = String(d.getDate()).padStart(2, "0"), mm = String(d.getMonth() + 1).padStart(2, "0"), yy = d.getFullYear();
        return dateFmt === "dmy" ? dd + "/" + mm + "/" + yy : mm + "/" + dd + "/" + yy;
      }
    }
    if (n.includes("email")) {
      v = v.toLowerCase().replace(/\s+/g, "").replace(/\s?dot\s?/g, ".").replace(/\s?at\s?/g, "@").replace(/@@/g, "@");
      return v;
    }
    if (n.includes("phone")) {
      const digits = v.replace(/\D/g, "");
      if (digits.length >= 7) return digits.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");
    }
    if (n.includes("name")) v = v.replace(/\b\w/g, c => c.toUpperCase());
    return v.charAt(0).toUpperCase() + v.slice(1);
  }

  function renderField() {
    const f = fields[current];
    $("progressFill").style.width = (current / fields.length * 100) + "%";
    $("fieldLabel").textContent = f.label;
    $("fieldHint").textContent = hintFor(f);
    $("transcript").textContent = SR ? "Tap the mic and speak your answer" : "Voice not supported here — tap “Type”";
    $("transcript").classList.remove("has-text");
    $("typeInput").value = "";
    $("typeArea").classList.add("hidden");
    $("confirmRow").classList.remove("show");
    const saved = savedMatches.get(f.name);
    if (saved) {
      savedBtn.textContent = "📋 Use saved: " + maskValue(saved);
      savedBtn.classList.remove("hidden");
    } else {
      savedBtn.classList.add("hidden");
    }
    speak("What is your " + f.label + "?");
  }

  function presentValue(val) {
    if (autoAdvance) acceptValue(val);
    else { pendingValue = val; $("confirmRow").classList.add("show"); }
  }

  function acceptValue(value) {
    if (current >= fields.length) return; // double-tap / late-event guard
    if (listening && recog) { gotFinal = true; try { recog.abort(); } catch (e) {} }
    const f = fields[current];
    answers[f.name] = value;
    try {
      if (f.type === "checkbox") { value === "yes" ? f.ref.check() : f.ref.uncheck(); }
      else f.ref.setText(value);
    } catch (e) { /* appearance quirks are non-fatal for the prototype */ }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    current++;
    if (current >= fields.length) finishFilling(); else renderField();
  }

  function startListening() {
    if (!SR) { toast("Voice input isn't supported in this browser — use Type instead"); return; }
    if (listening) { try { recog.stop(); } catch (e) {} return; }
    if (!store.get("voiceDisclosed", false)) {
      const ok = confirm("Quick privacy note:\n\nYour FILES and typed answers never leave this device.\n\nYour VOICE is transcribed by your browser's speech service (Google, on Chrome). SpeakFill itself stores nothing.\n\nTap OK to use voice, or Cancel to type instead.");
      if (!ok) return;
      store.set("voiceDisclosed", true);
    }
    recog = new SR();
    recog.lang = voiceLang;
    recog.interimResults = true;
    recog.continuous = false;
    lastTranscript = "";
    gotFinal = false;
    recog.onstart = () => {
      listening = true;
      $("micBtn").classList.add("listening");
      $("transcript").textContent = "Listening… speak, then tap the mic again to stop";
      resetSilenceTimer();
    };
    recog.onerror = (e) => {
      stopListeningUI();
      clearTimeout(silenceTimer);
      if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Mic is blocked — allow microphone access, or use Type");
      else if (e.error === "no-speech") toast("I didn't hear anything — tap the mic and try again");
      else if (e.error !== "aborted") toast("Didn't catch that — tap the mic and try again");
    };
    recog.onend = () => {
      stopListeningUI();
      clearTimeout(silenceTimer);
      if (gotFinal || current >= fields.length) return;
      if (lastTranscript.trim()) {
        $("transcript").textContent = lastTranscript;
        $("transcript").classList.add("has-text");
        presentValue(normalizeSpoken(lastTranscript, fields[current]));
      } else {
        $("transcript").textContent = "Tap the mic and speak your answer";
        $("transcript").classList.remove("has-text");
        toast("Didn't catch that — tap the mic and try again");
      }
    };
    recog.onresult = (e) => {
      let interim = "", final = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      const shown = final || interim;
      if (shown) {
        lastTranscript = shown;
        $("transcript").textContent = shown;
        $("transcript").classList.add("has-text");
        resetSilenceTimer(); // user is actively speaking — never cut them off
      }
      if (final) {
        gotFinal = true;
        clearTimeout(silenceTimer);
        try { recog.abort(); } catch (e) {}
        presentValue(normalizeSpoken(final, fields[current]));
      }
    };
    try { recog.start(); } catch (e) { /* double-tap guard */ }
  }
  function stopListeningUI() { listening = false; $("micBtn").classList.remove("listening"); }
  function resetSilenceTimer() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => { if (listening) { try { recog.stop(); } catch (e) {} } }, 15000);
  }

  $("micBtn").addEventListener("click", startListening);
  $("useBtn").addEventListener("click", () => { $("confirmRow").classList.remove("show"); acceptValue(pendingValue); });
  $("retryBtn").addEventListener("click", () => {
    $("confirmRow").classList.remove("show");
    $("transcript").textContent = "Tap the mic and speak your answer";
    $("transcript").classList.remove("has-text");
  });
  $("skipBtn").addEventListener("click", () => acceptValue(""));
  $("typeToggleBtn").addEventListener("click", () => {
    $("typeArea").classList.toggle("hidden");
    if (!$("typeArea").classList.contains("hidden")) $("typeInput").focus();
  });
  $("typeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); acceptValue(normalizeSpoken(e.target.value, fields[current])); }
  });

  // ---------- Review + download ----------
  function finishFilling() {
    $("progressFill").style.width = "100%";
    const list = $("reviewList");
    list.innerHTML = "";
    fields.forEach((f, i) => {
      const v = answers[f.name] || "";
      const row = document.createElement("div");
      row.className = "review-row flash";
      setTimeout(() => row.classList.remove("flash"), 1200 + i * 120);
      const lbl = document.createElement("div"); lbl.className = "lbl"; lbl.textContent = f.label;
      const val = document.createElement("div"); val.className = "val" + (v ? "" : " empty");
      val.textContent = v || "Skipped";
      row.appendChild(lbl); row.appendChild(val);
      row.addEventListener("click", () => {
        const nv = prompt(f.label, v);
        if (nv === null) return;
        answers[f.name] = nv;
        val.textContent = nv || "Skipped";
        val.classList.toggle("empty", !nv);
        try { f.type === "checkbox" ? (nv === "yes" ? f.ref.check() : f.ref.uncheck()) : f.ref.setText(nv); } catch (e) {}
      });
      list.appendChild(row);
    });
    showScreen("review");
    speak("All done! Review your answers, then download your form.");
  }

  $("downloadBtn").addEventListener("click", async () => {
    if (remember && !sharedOrigin) store.set("profile", { t: Date.now(), data: Object.assign({}, answers) });
    try {
      sanitizePdf(pdfDoc);
      const helv = await pdfDoc.embedFont(StandardFonts.Helvetica);
      try { pdfDoc.getForm().updateFieldAppearances(helv); } catch (e) {}
      const out = await pdfDoc.save();
      const blob = new Blob([out], { type: "application/pdf" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "speakfill-filled-form.pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast("🎉 Form downloaded!");
    } catch (e) {
      toast("Couldn't save this PDF — it may use an unsupported format");
    }
  });

  $("restartBtn").addEventListener("click", () => {
    pdfBytes = pdfDoc = null; fields = []; current = 0;
    Object.keys(answers).forEach(k => delete answers[k]);
    $("fileInput").value = "";
    showScreen("home");
  });

  // Saved-answer suggestion button (built here so it needs no markup changes)
  const savedBtn = document.createElement("button");
  savedBtn.type = "button";
  savedBtn.className = "btn btn-ghost hidden";
  savedBtn.style.marginTop = "0";
  savedBtn.style.marginBottom = "12px";
  $("fieldHint").insertAdjacentElement("afterend", savedBtn);
  savedBtn.addEventListener("click", () => {
    const v = savedMatches.get(fields[current] && fields[current].name);
    if (v) acceptValue(v);
  });

  // Demo hosts share one origin across projects — never persist answers there
  if (sharedOrigin) {
    remember = false;
    store.set("remember", false);
    $("rememberToggle").checked = false;
    $("rememberToggle").disabled = true;
    const desc = $("rememberToggle").closest(".toggle-row").querySelector("div div + div");
    if (desc) desc.textContent = "Disabled on this demo host — saved answers wouldn't be private here";
  }

  // ---------- Entry points ----------
  $("demoBtn").addEventListener("click", async () => {
    try {
      toast("Building your demo form…");
      const bytes = await makeDemoPdf();
      const n = await loadPdf(bytes);
      if (!n) { toast("No fillable fields found"); return; }
      current = 0;
      showScreen("fill");
      renderField();
    } catch (e) { toast("Couldn't build the demo — please reload and retry"); }
  });
  $("uploadBtn").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) { toast("That file is too large — 25 MB max"); return; }
    try {
      toast("Reading your PDF…");
      const buf = await file.arrayBuffer();
      const n = await loadPdf(new Uint8Array(buf));
      if (!n) { toast("That PDF has no fillable fields yet — v1 works with fillable PDFs. Try the demo!"); return; }
      current = 0;
      showScreen("fill");
      renderField();
    } catch (e2) { toast("Couldn't read that PDF — it may be encrypted or scanned"); }
  });
})();
