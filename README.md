<div align="center">

<img src="assets/banner.png" alt="UpworkExtractor Banner" width="100%" />

# UpworkExtractor

**Read-only Chrome extension (Manifest V3) that turns visible Upwork job listings into ready-to-paste LLM prompts.**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-14a800?style=flat-square&logo=googlechrome&logoColor=white)
![Zero API Calls](https://img.shields.io/badge/External_API_Calls-None-0f172a?style=flat-square)
![Read-Only](https://img.shields.io/badge/Mode-Read--Only_&_Local-0ea5e9?style=flat-square)
![Version](https://img.shields.io/badge/Version-0.1.0-64748b?style=flat-square)

</div>

---

## Why UpworkExtractor?

Instead of manually copying job details into ChatGPT/Claude or trusting automated bots, **UpworkExtractor** reads only what is already rendered in your active Upwork tab, builds a structured prompt with your profile and filters, and copies it straight to your clipboard.

- **100% Local & User-Triggered** — No background crawling, no auto-scrolling, no proposal auto-submission, and zero external network requests.
- **Feed Ranking Mode** — Extracts visible job cards on find-work pages, filters by minimum client rating and payment verification, and builds a prompt asking an LLM to rank your top *N* matches with red flags.
- **Cover Letter Mode** — Extracts a single open job page and builds a strict, anti-fluff prompt for a tailored cover letter under your target word count and tone.
- **Persistent Settings** — Your profile, filters, tone, and word limit are saved locally in `chrome.storage.local`.

---

## Installation (Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/Eyal-Elbaz/UpworkExtractor.git
   ```
2. Open `chrome://extensions` in Chrome (or any Chromium-based browser).
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `UpworkExtractor` folder.
5. Pin **UpworkExtractor** to your toolbar for quick access.

---

## Usage

| Mode | Where to open | Action | What gets copied |
| :--- | :--- | :--- | :--- |
| **Feed → What fits me?** | `upwork.com/nx/find-work/` or `/nx/s/find-work/` | Click **Feed → What fits me?** | Markdown-table ranking prompt with filtered jobs, budgets, skills, and client signals |
| **Job → Cover letter** | `upwork.com/jobs/...` | Click **Job → Cover letter** | Tailored cover-letter prompt with job description, skills, client info, tone, and word cap |

> **Tip:** After editing extension code, reload the extension on `chrome://extensions` **and** refresh the Upwork tab so the updated `content.js` is injected.

---

## Project Structure

```text
UpworkExtractor/
├── manifest.json          # Chrome Manifest V3 configuration & permissions
├── popup.html / .css / .js # Extension popup UI, settings persistence, clipboard flow
├── content.js             # DOM extractors for Upwork feed cards & single job pages
├── prompts.js             # Pure prompt-builder functions (unit-testable without Chrome)
├── test.html              # Browser-based fixture test runner
├── fixtures/              # Sanitized HTML fixtures for feed cards & job pages
├── icons/                 # Extension icons (SVG + 16/32/48/128px PNGs)
└── assets/                # README banner artwork
```

---

## Testing Locally

`test.html` runs the feed and job extractors against the local HTML fixtures and prints `PASS`/`FAIL` assertions. Because browsers block `fetch()` over `file://`, serve the folder over HTTP:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000/test.html](http://localhost:8000/test.html) in your browser.

---

## Updating Selectors

All Upwork DOM selectors live in [`content.js`](content.js). Selectors are ordered from most stable (`data-test` attributes) to semantic classes, with position-based fallbacks marked as fragile.

If a field starts returning empty after an Upwork UI update:
1. Inspect the element in Chrome DevTools.
2. Update the corresponding selector in `extractTile` / `FEED_TILE_SELECTORS` (feed) or `JOB_SELECTORS` (job page).

### Known Fragile Selectors
- **Feed meta row** (budget / level / time): `.d-flex.flex-wrap.body-medium...` (structural, no `data-test`).
- **Feed client country**: last secondary-text `<span>` in the bottom info row.
- **Job page**: `JOB_SELECTORS` uses layered fallbacks; capture a live job page into `fixtures/job-page.html` to lock down exact selectors.
- **Proposals tier**: relies on `[data-test="proposals-tier"]`.
- **Payment verified**: relies on `.is-verified` or `"Payment verified"` text.
