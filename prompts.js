// prompts.js - pure functions turning extracted data into LLM prompts.
// No chrome.* calls, so this file can be unit-tested in a plain page.

function cleanText(value, maxLen) {
  const s = String(value || "").replace(/\s+/g, " ").trim();
  if (!maxLen || s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1).trimEnd() + "…";
}

function formatJobForPrompt(job, index) {
  const title = cleanText(job?.title, 120) || "(untitled job)";
  const url = cleanText(job?.url, 300);
  const budget = cleanText(job?.budget, 80) || "not stated";
  const level = cleanText(job?.level, 40) || "not stated";
  const posted = cleanText(job?.posted, 60) || "unknown";
  const proposals = cleanText(job?.proposals, 60) || "unknown";
  const rating = cleanText(job?.clientRating, 20) || "no rating";
  const country = cleanText(job?.clientCountry, 60) || "unknown country";
  const payment = job?.paymentVerified ? "payment verified" : "payment NOT verified";
  const skills = Array.isArray(job?.skills) && job.skills.length
    ? job.skills.slice(0, 12).map((s) => cleanText(s, 40)).filter(Boolean).join(", ")
    : "none listed";
  const description = cleanText(job?.description, 260) || "(no description extracted)";

  const lines = [];
  lines.push(`${index}. ${title}`);
  if (url) lines.push(`- URL: ${url}`);
  lines.push(`- Budget: ${budget} | Level: ${level} | Posted: ${posted} | Proposals: ${proposals}`);
  lines.push(`- Client: ${rating} | ${country} | ${payment}`);
  lines.push(`- Skills: ${skills}`);
  lines.push(`- Description: ${description}`);
  return lines.join("\n");
}

function buildFeedPrompt({ profile, jobs, options }) {
  const opts = options || {};
  const topN = Number.isFinite(Number(opts.topN)) && Number(opts.topN) >= 1
    ? Math.floor(Number(opts.topN))
    : 5;
  const minClientRating = Number.isFinite(Number(opts.minClientRating))
    ? Math.max(0, Math.min(5, Number(opts.minClientRating)))
    : 0;
  const requirePaymentVerified = opts.requirePaymentVerified ?? false;

  const list = Array.isArray(jobs) ? jobs : [];
  const kept = [];
  const dropped = [];
  for (const job of list) {
    const rating = parseFloat(job?.clientRating) || 0;
    if (minClientRating > 0 && rating < minClientRating) {
      dropped.push({ job, reason: `rating ${job?.clientRating || "none"} < ${minClientRating}` });
      continue;
    }
    if (requirePaymentVerified && !job?.paymentVerified) {
      dropped.push({ job, reason: "payment not verified" });
      continue;
    }
    kept.push(job);
  }

  // Send every job that passed the filters (up to maxJobs, a size guard), so the model
  // ranks the whole feed. topN only controls how many results the model returns.
  const maxJobs = Number.isFinite(Number(opts.maxJobs)) && Number(opts.maxJobs) >= 1
    ? Math.floor(Number(opts.maxJobs))
    : 40;
  const selected = kept.slice(0, maxJobs);
  const overCap = kept.length - selected.length;

  const lines = [];
  lines.push("You are helping a freelancer pick the best Upwork jobs to apply to.");
  lines.push("");
  lines.push("## My profile");
  lines.push(cleanText(profile, 4000) || "(no profile provided)");
  lines.push("");
  lines.push("## Task");
  lines.push(`From the jobs below, pick the best ${topN} matches for my profile.`);
  lines.push("For each picked job, evaluate fit based on: skill match, scope clarity, budget/terms, client quality, and proposal competition.");
  lines.push("Red flags to call out: low budget, vague scope, unclear deliverable, risky client signals, too many proposals, or unverified payment.");
  lines.push("Do not invent facts that are not in the job data or my profile.");
  lines.push("");
  lines.push("## Output format (strict)");
  lines.push("Return a markdown table with exactly these columns:");
  lines.push("| Rank | # | Job | Fit/10 | Why it fits | Red flags |");
  lines.push(`Include exactly ${topN} rows (or fewer only if fewer jobs were provided).`);
  lines.push("After the table, add one line: `Skip:` followed by 2-3 job numbers that are poor fits and a short reason.");
  lines.push("");
  lines.push(`## Jobs (${selected.length} shown; ${list.length} extracted, ${kept.length} passed filters, ${dropped.length} filtered out)`);
  if (overCap > 0) {
    lines.push(`Note: ${overCap} additional jobs passed filters but were omitted to keep the prompt short.`);
  }
  if (dropped.length) {
    const droppedSummary = dropped.slice(0, 8).map((d) => `${cleanText(d.job?.title, 50) || "untitled"} (${d.reason})`).join("; ");
    const extra = dropped.length > 8 ? `; +${dropped.length - 8} more` : "";
    lines.push(`Filtered out: ${droppedSummary}${extra}`);
  }
  lines.push("");
  selected.forEach((job, i) => {
    lines.push(formatJobForPrompt(job, i + 1));
    lines.push("");
  });

  return lines.join("\n").trim();
}

function formatJobForCoverLetter(job) {
  const title = cleanText(job?.title, 160) || "(untitled job)";
  const url = cleanText(job?.url, 300);
  const budget = cleanText(job?.budget, 100) || "not stated";
  const level = cleanText(job?.level, 60) || "not stated";
  const posted = cleanText(job?.posted, 80) || "unknown";
  const proposals = cleanText(job?.proposals, 80) || "unknown";
  const skills = Array.isArray(job?.skills) && job.skills.length
    ? job.skills.slice(0, 15).map((s) => cleanText(s, 50)).filter(Boolean).join(", ")
    : "none listed";
  const description = cleanText(job?.description, 3000) || "(no description extracted)";
  const clientInfo = cleanText(job?.clientInfo, 400) || "not available";

  const lines = [];
  lines.push(`Title: ${title}`);
  if (url) lines.push(`URL: ${url}`);
  lines.push(`Budget: ${budget}`);
  lines.push(`Level: ${level}`);
  lines.push(`Posted: ${posted}`);
  lines.push(`Proposals: ${proposals}`);
  lines.push(`Skills: ${skills}`);
  lines.push(`Client info: ${clientInfo}`);
  lines.push("Description:");
  lines.push(description);
  return lines.join("\n");
}

function buildCoverLetterPrompt({ profile, job, options }) {
  const opts = options || {};
  const tone = cleanText(opts.tone, 80) || "professional but friendly";
  const maxWords = Number.isFinite(Number(opts.maxWords)) && Number(opts.maxWords) >= 1
    ? Math.floor(Number(opts.maxWords))
    : 150;

  const lines = [];
  lines.push("You are helping a freelancer write a strong Upwork cover letter.");
  lines.push("");
  lines.push("## My profile");
  lines.push(cleanText(profile, 4000) || "(no profile provided)");
  lines.push("");
  lines.push("## Job");
  lines.push(formatJobForCoverLetter(job || {}));
  lines.push("");
  lines.push("## Task");
  lines.push(`Write a cover letter under ${maxWords} words.`);
  lines.push("Requirements:");
  lines.push("- Open with a concrete detail from the job post (never \"Dear Sir/Madam\" or \"I am writing to apply\").");
  lines.push("- Map 2-3 of my real strengths to the job's stated needs.");
  lines.push("- Mention a relevant past result only if it appears in my profile. Do not invent experience, clients, metrics, or tools.");
  lines.push("- End with one specific, relevant question about the project.");
  lines.push(`- Tone: ${tone}.`);
  lines.push("- Plain text only. No filler, no buzzwords, no placeholders in brackets.");
  return lines.join("\n");
}

// Expose for non-module use in the browser.
if (typeof window !== "undefined") {
  window.buildFeedPrompt = buildFeedPrompt;
  window.buildCoverLetterPrompt = buildCoverLetterPrompt;
}
