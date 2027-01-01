# Advanced Market Sentiment Cockpit (AMS Cockpit)

A mobile-first market cockpit for a long-term ETF investor. It starts with one world ETF (price, own purchases, trend, next purchase date) and adds a market page that condenses volatility, sentiment, credit, breadth and trend into one traffic light. AI commentary via the Gemini API is optional and checked against the data before it is shown.

**Live demo:** https://17x5.github.io/ADM_2026_07_16/

## Features

- **ETF page (start):** price, chart with purchases, 200-day line, previous high and crashes, gain and loss, trend phase, historical 3-month outlook, tax figures
- **Market page:** traffic light, six indicator groups with detail pages, S&P 500 market phase
- **Tabs on both pages:** situation, action (purchase plan), indicators, question to Gemini
- **Purchase plan:** monthly tranche plus extra tranches at every 5 % below the high (1, 2, 3, then 4 per step)
- **Gemini commentary** in three levels. Numbers and headline references are verified, unusable answers are rejected
- **Push messages** via ntfy: phase changes, daily moves, golden and death cross, purchase day
- Purchases with quantities are stored only in the browser. `data/trades.json` can hold date, type and price for the chart on other devices, never quantities or amounts

## Tech Stack

- **Frontend:** vanilla JavaScript, HTML and CSS in a few files, no build step, no framework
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
| `index.html` | Page structure, loads the files below |
| `css/cockpit.css` | Design |
| `js/logik.js` | Rules and calculations, no drawing |
| `js/gemini.js` | Gemini requests and answer checks |
| `js/charts.js` | Shared by all pages: colors, icons, charts |
| `js/etf.js` | ETF page and purchases |
| `js/markt.js` | Market page: smileys, indicators, market phase |
| `js/app.js` | Frame for all pages: header, page turning, tabs, events, start |
| `scripts/update_market.py` | Fetches and calculates all market data |
| `scripts/notify.py` | Push messages |
| `scripts/release.py` | Backup and version stamp before each upload |
| `data/market.json` | Current values, loaded on every start |
| `data/charts.json` | Up to 10 years of history, loaded on demand |
| `data/trades.json` | Purchase and sale points for the chart: date, type, price |
| `data/daily.json`, `data/notify.json` | Daily extract, state of the push messages |
| `tests/` | Tests for cockpit, data script, ETF and push messages, run on every change |
| `backup/` | The last versions before each change; older ones are in the Git history |

The Gemini API key is never exposed to the client. The worker validates the request origin and forwards the prompt with a server-side secret.

## Development Process

The project started with a single traffic light and a handful of data sources. It then grew step by step: more indicators, one common data pipeline, market phases and a purchase plan, automated tests, push messages, the ETF page, and finally the market mood as the start page.

## Lessons Learned: API Key Exposure Incident

During operation, Google suspended the project's Cloud/API access due to abuse detected on the exposed Gemini API key, which had been stored directly in the client-side JavaScript — a common but serious mistake for static-hosted projects with no backend.

**Response:**
1. Diagnosed the issue via Google's suspension notice and confirmed the key had been scraped from the public source.
2. Revoked the compromised key.
3. Redesigned the architecture to introduce a **Cloudflare Worker as an API proxy**, so the key lives only as a server-side secret and never reaches the browser.
4. Added an origin check and CORS handling to the proxy to restrict which sites can call it.

This is the single most valuable takeaway from the project: a working demo is not the same as a secure one, and static hosting requires deliberate architectural choices to keep secrets out of client code.

## Deliberate Architecture Decision: Few Files, No Build Step

The project was a single `index.html` for a long time, because an early attempt with many small modules made AI-assisted development harder. When the file passed 3,000 lines it was split into one stylesheet and four scripts with clear responsibilities, and deliberately no further. The scripts share one global scope and load in a fixed order. `scripts/release.py` writes the same version into the page and all file addresses, so a browser never mixes old and new parts.

## Running Locally

No build step required — this is a static site.

1. Clone the repository
2. Deploy your own Cloudflare Worker proxy for the Gemini API (see `workerUrl` in `js/logik.js`) and update the URL to point to your instance
3. Serve the folder with any static file server, for example `python3 -m http.server`

## License

All rights reserved — see [LICENSE](LICENSE). This repository is shared as a work sample; viewing is welcome, reuse requires permission.

## Author

Leonardo Curcuruto © 2026, Switzerland
