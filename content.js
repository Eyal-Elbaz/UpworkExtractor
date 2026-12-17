// content.js - DOM extraction for Upwork pages.

// --- Shared helpers ---

// Collapse whitespace and return "" for null/undefined.
function text(el) {
  if (!el) return "";
  return (el.textContent || "").replace(/\s+/g, " ").trim();
}

// Resolve a (possibly relative) href into an absolute URL with query/hash stripped.
function resolveUrl(href) {
  if (!href) return "";
  try {
    const u = new URL(href, location.origin);
    u.search = "";
    u.hash = "";
    return u.href;
  } catch (e) {
    console.warn("[UpworkExtractor] bad url", href, e);
    return "";
  }
}

// --- Feed extractor ---

const FEED_TILE_SELECTORS = [
  '[data-test="job-tile"]',
  '[data-test="JobTile"]',
  'article[data-test*="JobTile"]',
  'section[data-test*="JobTile"]',
  '[data-ev-label*="search_results"] article',
  '[data-ev-sublocation="job_feed_tile"]',
  'article.job-tile',
  'section.job-tile',
];

function findFeedTiles() {
  const tried = [];
  for (const sel of FEED_TILE_SELECTORS) {
    try {
      const tiles = [...document.querySelectorAll(sel)];
      tried.push({ sel, count: tiles.length });
      if (tiles.length) return { tiles, selector: sel, tried };
    } catch (e) {
      console.warn("[UpworkExtractor] bad tile selector", sel, e);
      tried.push({ sel, error: String(e?.message || e) });
    }
  }

  // Fallback: find job links and climb to a likely card container.
  const jobLinks = [...document.querySelectorAll('a[href*="/jobs/"]')].filter((a) => /~[0-9a-z]+/i.test(a.getAttribute("href") || ""));
  const cards = [];
  const seen = new Set();
  for (const link of jobLinks) {
    const card = link.closest('article, section, [data-test*="job-tile"], [data-test*="JobTile"], li, div.air3-card, div[data-ev-sublocation="job_feed_tile"]');
    if (!card || seen.has(card)) continue;
    // Avoid climbing to a huge container that holds many job links.
    const linkCount = [...card.querySelectorAll('a[href*="/jobs/"]')].filter((a) => /~[0-9a-z]+/i.test(a.getAttribute("href") || "")).length;
    if (linkCount > 3) continue;
    seen.add(card);
    cards.push(card);
  }
  if (cards.length) {
    return { tiles: cards, selector: "fallback:link-ancestor", tried, jobLinkCount: jobLinks.length };
  }

  return { tiles: [], selector: "", tried, jobLinkCount: jobLinks.length };
}

function extractTile(tile) {
  // Title + link
  const titleLink =
    tile.querySelector('[data-test="job-title"] a') ||
    tile.querySelector('[data-test="JobTileTitle"] a') ||
    tile.querySelector("h3 a") ||
    tile.querySelector('h2 a') ||
    tile.querySelector("a.job-title-link") ||
    tile.querySelector('a[href*="/jobs/"]');
  const title = text(titleLink);
  const url = resolveUrl(titleLink?.getAttribute("href") || "");

  // Posted time: first span inside the label-small row.
  const labelRow = tile.querySelector(".label-small");
  const posted = text(labelRow?.querySelector("span"));

  // Proposals tier.
  const proposals = text(tile.querySelector('[data-test="proposals-tier"]'));

  // Meta row (budget/level/time/hours): container with body-medium. Position-based, fragile.
  const metaRow =
    tile.querySelector(".d-flex.flex-wrap.body-medium.secondary-text-color") ||
    tile.querySelector(".d-flex.flex-wrap.body-medium") ||
    tile.querySelector(".d-flex.gap-3.body-medium");
  const meta = [...(metaRow?.querySelectorAll(":scope > span") || [])]
    .map((s) => text(s))
    .filter((s) => s.length > 0);

  const budget = meta.find((m) => /^Hourly/i.test(m) || /^Fixed/i.test(m)) || "";
  const levels = ["Entry level", "Intermediate", "Expert"];
  const level = meta.find((m) => levels.includes(m)) || "";

  // Description (first paragraph-ish element).
  const descEl = tile.querySelector("p.body-medium") || tile.querySelector("p");
  const description = text(descEl).slice(0, 1500);

  // Skills from the chip group.
  const skillEls = tile.querySelectorAll('[data-test="attr-item"]');
  const skills = [...skillEls]
    .map((a) => text(a.querySelector('[data-test="tag"]') || a))
    .filter(Boolean);

  // Payment verified.
  const paymentVerified =
    !!tile.querySelector(".is-verified") || /payment verified/i.test(tile.textContent || "");

  // Client rating.
  const clientRating = text(tile.querySelector(".ngm-rating-minimal-text"));

  // Client country: position-based, fragile. Last secondary-text span in the card that is not
  // the payment/spend label. Does not depend on the rating, which new clients lack.
  const countryCandidates = [...tile.querySelectorAll("span.body-medium.secondary-text-color")]
    .map((s) => text(s))
    .filter((s) => s && !/payment|verified|spent|hire rate|reviews?/i.test(s));
  const clientCountry = countryCandidates.length ? countryCandidates[countryCandidates.length - 1] : "";

  return {
    title,
    url,
    posted,
    proposals,
    meta,
    budget,
    level,
    description,
    skills,
    paymentVerified,
    clientRating,
    clientCountry,
  };
}

function extractFeed() {
  const { tiles, selector, tried, jobLinkCount } = findFeedTiles();
  const seen = new Set();
  const jobs = [];
  tiles.forEach((tile) => {
    try {
      const job = extractTile(tile);
      const hasSignal = !!(job.url || job.title || job.description);
      if (!hasSignal) return; // skip empty containers matched by broad fallbacks
      if (job.url) {
        if (seen.has(job.url)) return; // dedup by url
        seen.add(job.url);
      }
      jobs.push(job);
    } catch (e) {
      console.warn("[UpworkExtractor] tile extraction failed", e);
    }
  });
  const debug = { selector, tileCount: tiles.length, url: location.href, tried: tried || [], jobLinkCount: jobLinkCount || 0 };
  console.info("[UpworkExtractor] feed extraction", { ...debug, jobs: jobs.length });
  return { jobs, debug };
}

// --- Job page extractor ---
// Layered fallbacks: data-test attribute-contains selectors first, then semantic tags.
// Real job-page markup is unconfirmed; selectors here are best-effort fallbacks.

const JOB_SELECTORS = {
  title: ["h1", '[data-test*="title"]'],
  description: ['[data-test*="description"]', '[class*="description"]', "main"],
  skills: ['[data-test*="skill"] a', '[data-test*="skill"] span', '[class*="skill"] a', '[class*="skill"] span', '[data-test*="skill"]', '[class*="skill"]'],
  budget: ['[data-test*="budget"]', '[class*="budget"]'],
  clientInfo: ['[data-test*="client"]', '[class*="client"]'],
};

// Returns the text and the selector that matched, so callers can tell a weak fallback from a real hit.
function queryFirstWithSource(selectors) {
  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el) {
        const t = text(el);
        if (t) return { text: t, selector: sel };
      }
    } catch (e) {
      console.warn("[UpworkExtractor] bad selector", sel, e);
    }
  }
  return { text: "", selector: "" };
}

function queryFirst(selectors) {
  return queryFirstWithSource(selectors).text;
}

function queryAllText(selectors) {
  for (const sel of selectors) {
    try {
      const els = document.querySelectorAll(sel);
      if (els && els.length) {
        const vals = [...els].map((e) => text(e)).filter(Boolean);
        if (vals.length) return vals;
      }
    } catch (e) {
      console.warn("[UpworkExtractor] bad selector", sel, e);
    }
  }
  return [];
}

function extractJob() {
  const title = queryFirst(JOB_SELECTORS.title);
  const descHit = queryFirstWithSource(JOB_SELECTORS.description);
  const description = descHit.text.slice(0, 6000);
  // "main" is a last resort that includes page chrome; the popup warns when it was used.
  const descriptionIsFallback = descHit.selector === "main";
  const skills = [...new Set(queryAllText(JOB_SELECTORS.skills))];
  const budget = queryFirst(JOB_SELECTORS.budget);
  const clientInfo = queryFirst(JOB_SELECTORS.clientInfo).slice(0, 400);
  let url = "";
  try {
    const u = new URL(location.href);
    u.search = "";
    u.hash = "";
    url = u.href;
  } catch (e) {
    url = location.href;
  }
  return { title, url, description, descriptionIsFallback, skills, budget, clientInfo };
}

// --- Messaging (guarded so this file also loads in plain pages like test.html) ---

if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      if (msg?.type === "FEED") {
        const result = extractFeed();
        sendResponse({ ok: true, jobs: result.jobs, debug: result.debug });
      } else if (msg?.type === "JOB") {
        sendResponse({ ok: true, job: extractJob() });
      } else {
        sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (e) {
      console.warn("[UpworkExtractor] message handling failed", e);
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
  });
}

// --- DevTools exposure ---

if (typeof window !== "undefined") {
  window.__upworkExtractor = { extractFeed, extractJob };
}
