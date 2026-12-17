const FIELDS = ["profile", "topN", "minClientRating", "requirePaymentVerified", "tone", "maxWords"];
const DEFAULTS = {
  profile: "",
  topN: 5,
  minClientRating: 0,
  requirePaymentVerified: false,
  tone: "professional but friendly",
  maxWords: 150,
};

let saveTimer = null;
let lastPrompt = "";

function setSaveHint(text, isSaving = false) {
  const hint = document.getElementById("saveHint");
  if (!hint) return;
  hint.textContent = text;
  hint.classList.toggle("saving", isSaving);
}

function scheduleSave() {
  setSaveHint("Saving…", true);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettings, 300);
}

function getSettings() {
  const s = {};
  s.profile = document.getElementById("profile").value;
  s.topN = parseInt(document.getElementById("topN").value, 10);
  if (!Number.isFinite(s.topN) || s.topN < 1) s.topN = DEFAULTS.topN;
  s.minClientRating = parseFloat(document.getElementById("minClientRating").value);
  if (isNaN(s.minClientRating)) s.minClientRating = DEFAULTS.minClientRating;
  s.requirePaymentVerified = document.getElementById("requirePaymentVerified").checked;
  s.tone = document.getElementById("tone").value || DEFAULTS.tone;
  s.maxWords = parseInt(document.getElementById("maxWords").value, 10);
  if (!Number.isFinite(s.maxWords) || s.maxWords < 1) s.maxWords = DEFAULTS.maxWords;
  return s;
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(FIELDS);
  const s = { ...DEFAULTS, ...stored };
  document.getElementById("profile").value = s.profile;
  document.getElementById("topN").value = s.topN;
  document.getElementById("minClientRating").value = s.minClientRating;
  document.getElementById("requirePaymentVerified").checked = !!s.requirePaymentVerified;
  document.getElementById("tone").value = s.tone;
  document.getElementById("maxWords").value = s.maxWords;
}

async function saveSettings() {
  const s = getSettings();
  await chrome.storage.local.set(s);
  setSaveHint("Saved", false);
}

function setStatus(msg, kind = "info") {
  const el = document.getElementById("status");
  el.textContent = msg;
  el.hidden = !msg;
  el.classList.remove("is-success", "is-warn", "is-error");
  if (kind === "success") el.classList.add("is-success");
  else if (kind === "warn") el.classList.add("is-warn");
  else if (kind === "error") el.classList.add("is-error");
}

function showPreview(text, promptToCopy) {
  lastPrompt = promptToCopy || "";
  const wrap = document.getElementById("previewWrap");
  const pre = document.getElementById("preview");
  pre.textContent = text || "";
  wrap.hidden = !text;
}

function setButtonsBusy(busy) {
  document.getElementById("feedBtn").disabled = busy;
  document.getElementById("jobBtn").disabled = busy;
}

async function sendToTab(type) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("Open an Upwork page first.");
  const url = tab.url || "";
  if (!/^https:\/\/www\.upwork\.com\//.test(url)) throw new Error("Open an Upwork page first.");
  let response;
  try {
    response = await chrome.tabs.sendMessage(tab.id, { type });
  } catch (e) {
    throw new Error("Reload the Upwork tab, then try again. (The extension's content script is not running on this page yet.)");
  }
  if (!response || !response.ok) throw new Error(response?.error || "Extraction failed");
  return response;
}

async function runAction(fn) {
  setButtonsBusy(true);
  setStatus("Extracting from active Upwork tab…");
  try {
    await fn();
  } catch (e) {
    setStatus(e?.message || String(e), "error");
  } finally {
    setButtonsBusy(false);
  }
}

document.getElementById("feedBtn").addEventListener("click", () => {
  runAction(async () => {
    const res = await sendToTab("FEED");
    const jobs = res.jobs || [];
    if (jobs.length === 0) {
      const debug = res.debug;
      if (!debug) {
        throw new Error("No job cards found. The content script looks outdated (no debug info). Reload the extension on chrome://extensions, then refresh the Upwork tab, then try again.");
      }
      const parts = [];
      if (debug.selector) {
        parts.push(`Matched selector "${debug.selector}" but extracted 0 usable jobs.`);
      } else {
        parts.push("No known job-card selector matched on this page.");
      }
      if (typeof debug.jobLinkCount === "number") parts.push(`Job links seen: ${debug.jobLinkCount}.`);
      if (debug.url) parts.push(`Page: ${debug.url}`);
      parts.push("Scroll so cards load, reload the extension + refresh the Upwork tab, then try again. If it still fails, Upwork markup changed (update content.js FEED_TILE_SELECTORS).");
      throw new Error(`No job cards found. ${parts.join(" ")}`);
    }
    const s = getSettings();
    const options = {
      topN: s.topN,
      minClientRating: s.minClientRating,
      requirePaymentVerified: s.requirePaymentVerified,
      outputFormat: "markdown table",
    };
    const prompt = buildFeedPrompt({ profile: s.profile, jobs, options });
    await navigator.clipboard.writeText(prompt);
    const note = jobs.length < 3 ? ` Note: only ${jobs.length} card(s) found; scroll for more.` : "";
    setStatus(`Copied full prompt (${prompt.length} chars, ${jobs.length} jobs).${note}`, "success");
    const previewJobs = jobs.slice(0, 8).map((j, i) => `${i + 1}. ${j.title || "(untitled)"}`).join("\n");
    const more = jobs.length > 8 ? `\n…and ${jobs.length - 8} more jobs (all included in copied prompt).` : "";
    showPreview(`Included jobs:\n${previewJobs}${more}`, prompt);
  });
});

document.getElementById("jobBtn").addEventListener("click", () => {
  runAction(async () => {
    const res = await sendToTab("JOB");
    const job = res.job || {};
    if (!job.description) {
      throw new Error("Could not find the job description. Selectors in JOB_SELECTORS need updating.");
    }
    const s = getSettings();
    const options = { tone: s.tone, maxWords: s.maxWords };
    const { descriptionIsFallback, ...jobData } = job;
    const prompt = buildCoverLetterPrompt({ profile: s.profile, job: jobData, options });
    await navigator.clipboard.writeText(prompt);
    const warn = job.descriptionIsFallback
      ? " Warning: description came from a broad fallback and may include page chrome; review it before pasting."
      : "";
    setStatus(`Copied ${prompt.length} characters (1 job).${warn}`, job.descriptionIsFallback ? "warn" : "success");
    showPreview(prompt.slice(0, 320) + (prompt.length > 320 ? "…" : ""), prompt);
  });
});

document.getElementById("copyAgainBtn").addEventListener("click", async () => {
  if (!lastPrompt) return;
  try {
    await navigator.clipboard.writeText(lastPrompt);
    const btn = document.getElementById("copyAgainBtn");
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = "Copy again"; }, 1200);
  } catch (e) {
    setStatus("Clipboard write failed: " + (e?.message || String(e)), "error");
  }
});

FIELDS.forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  const evt = el.type === "checkbox" ? "change" : "input";
  el.addEventListener(evt, scheduleSave);
});

loadSettings();
