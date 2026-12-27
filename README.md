# Advanced Market Sentiment Cockpit (AMS Cockpit)

A mobile-first market cockpit for a long-term ETF investor. It starts with one world ETF (price, own purchases, trend, next purchase date) and adds a market page that condenses volatility, sentiment, credit, breadth and trend into one traffic light. AI commentary via the Gemini API is optional and checked against the data before it is shown.

**Live demo:** https://17x5.github.io/ADM_2026_07_16/

## Features

- **ETF page (start):** price, chart with purchases, 200-day line, previous high and crashes, gain and loss, trend phase, historical 3-month outlook, tax figures
- **Market page:** traffic light, six indicator groups with detail pages, S&P 500 market phase
- **Tabs on both pages:** situation, action (purchase plan), indicators, question to Gemini
- **Purchase plan:** monthly tranche plus extra tranches at every 5 % below the high
- **Gemini commentary** in three levels. Numbers and headline references are verified, unusable answers are rejected
- **Push messages** via ntfy: phase changes, daily moves, purchase day
- Purchases are stored only in the browser, never in this repository

## Tech Stack

- **Frontend:** vanilla JavaScript, HTML and CSS in one file, no build step, no framework
- **Data pipeline:** one GitHub Actions workflow runs a Python script and writes static JSON files
- **AI integration:** Google Gemini API through a Cloudflare Worker proxy
- **Hosting:** GitHub Pages, published from the main branch

## Architecture

```
GitHub Actions (every 30 min on weekdays)
   scripts/update_market.py  →  data/*.json
   scripts/notify.py         →  ntfy push messages

Browser  →  index.html + data/*.json
         →  Cloudflare Worker (holds the API key)  →  Gemini API
```

| Path | Purpose |
| --- | --- |
| `index.html` | The cockpit, divided into eight labelled sections |
| `scripts/update_market.py` | Fetches and calculates all market data |
| `scripts/notify.py` | Push messages |
| `data/market.json` | Current values, loaded on every start |
| `data/charts.json` | Up to 10 years of history, loaded on demand |
| `data/daily.json`, `data/notify.json` | Daily extract, state of the push messages |
| `tests/` | Tests for cockpit, data script, ETF and push messages, run on every change |
| `backup/` | The last versions before each change; older ones are in the Git history |

The Gemini API key is never exposed to the client. The worker validates the request origin and forwards the prompt with a server-side secret.

## Development Process

The project started with a single traffic light and a handful of data sources. It then grew step by step: more indicators, one common data pipeline, market phases and a purchase plan, automated tests, push messages, and finally the ETF as the start page.

## Lessons Learned: API Key Exposure Incident

During operation, Google suspended the project's Cloud/API access due to abuse detected on the exposed Gemini API key, which had been stored directly in the client-side JavaScript — a common but serious mistake for static-hosted projects with no backend.

**Response:**
1. Diagnosed the issue via Google's suspension notice and confirmed the key had been scraped from the public source.
2. Revoked the compromised key.
3. Redesigned the architecture to introduce a **Cloudflare Worker as an API proxy**, so the key lives only as a server-side secret and never reaches the browser.
4. Added an origin check and CORS handling to the proxy to restrict which sites can call it.

This is the single most valuable takeaway from the project: a working demo is not the same as a secure one, and static hosting requires deliberate architectural choices to keep secrets out of client code.

## Deliberate Architecture Decision: Single-File Structure

The project intentionally remains a single `index.html` file rather than being split into modules. An attempt at modularization made iterative, AI-assisted development significantly harder to manage in practice (context fragmentation across files). Structure is instead maintained through clearly labeled sections within the file (configuration, helpers, data, logic, Gemini, rendering, events, state and start).

## Running Locally

No build step required — this is a static site.

1. Clone the repository
2. Deploy your own Cloudflare Worker proxy for the Gemini API (see `index.html`, `GEMINI_PROXY_URL`) and update the URL to point to your instance
3. Serve `index.html` with any static file server, or open it directly in a browser

## License

All rights reserved — see [LICENSE](LICENSE). This repository is shared as a work sample; viewing is welcome, reuse requires permission.

## Author

Leonardo Curcuruto © 2026, Switzerland
