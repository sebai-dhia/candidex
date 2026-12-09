# <img src="public/candidex_logo.png" alt="Candidex logo" width="36" align="left" /> Candidex

**Free, open-source job application tracker that saves straight into your own Google Sheet.**

No subscription. No third-party account. No backend server. Works on LinkedIn, Indeed, Greenhouse, Lever, Workday, and any company career page.

<p align="left">
  <a href="https://chromewebstore.google.com/detail/candidex/nbmbbbdlnkoaaomijbmjllmgojpkoknm">
    <img src="https://img.shields.io/badge/Chrome_Web_Store-Install_Free-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Install Candidex free on Chrome Web Store" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License: MIT" />
  </a>
</p>

Candidex opens as a lightweight slide-out panel on top of any job listing, lets you log applications in seconds (manually or with optional BYO-key AI capture), and syncs directly to a Google Sheet in your own Google Drive.

![Candidex in use on a job search page](landing/images/promotional.png)

## Why Candidex?

Job searching gets messy fast. You apply from LinkedIn, company career pages, job boards, newsletters, and random tabs you swear you will remember later.

Candidex gives you one lightweight place to track it all:

- Log applications without leaving the job page.
- See your application stats at a glance.
- Search old applications when a company finally replies.
- Update statuses like Applied, Interview, Offer, Rejected, or Withdrawn.
- Keep ownership of your data in your own Google Drive.

No backend. No hosted database. No account on a third-party job tracker.

## Features

- **Slide-out panel** - Use Candidex directly on top of job search pages.
- **Dashboard** - View totals, response rate, success rate, platforms, countries, work types, and recent applications.
- **New application form** - Save company, role, platform, links, country, work type, date, status, and notes.
- **Response tracking** - Search by company or role, then update status and interview date.
- **Google Sheets storage** - Your applications live in a Sheet created in your own Google Drive.
- **Open source** - The source is public on GitHub so you can inspect how it works.

## Browser Support

Candidex is built as a Chromium Manifest V3 extension.

| Browser | Status |
| --- | --- |
| Chrome | Supported |
| Opera | Supported |
| Edge / Brave / Vivaldi | Supported, lightly tested |
| Firefox | Future investigation |

Google sign-in adapts to the browser: Chrome uses the native `chrome.identity.getAuthToken` flow, while Opera, Edge, Brave, and Vivaldi fall back to `launchWebAuthFlow`. Both paths are implemented and shipped.

## Privacy

Candidex is built around a simple rule: your job search data should belong to you.

- Your applications are stored in your own Google Sheet (same Google account can access them from another browser).
- AI API keys stay on the browser where you connect them — never in Sheets. Optional session-only mode clears the key when the browser closes.
- Candidex does not run a backend server.
- Candidex does not collect analytics or telemetry.
- Candidex does not use cookies or tracking pixels.
- Google OAuth runs through the browser extension identity flow.
- OAuth client IDs are not stored in git. Production builds read them from a local `.env` file and bake them into the ZIP. There is no `client_secret`.

Read the full policy in `docs/privacy-policy.md`.

## Installation

Install the official Candidex release directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/candidex/nbmbbbdlnkoaaomijbmjllmgojpkoknm)**.

Candidex is compatible with Google Chrome, Brave, Microsoft Edge, Opera, and Vivaldi (all Chromium browsers can install directly from the Chrome Web Store).

## Development & Building from Source

If you want to run Candidex locally or inspect/modify the code:

### Prerequisites

- Node.js 22.22.3+ (see `.nvmrc`)
- npm 10+
- Chrome, Opera, or another Chromium-based browser

### Build & Setup

```bash
git clone https://github.com/sebai-dhia/candidex.git
cd candidex
npm install
copy .env.example .env   # then put your own Google OAuth client IDs in .env
npm run build
```

On macOS/Linux use `cp .env.example .env` instead of `copy`.

Google sign-in only works after you create your own OAuth clients in Google Cloud Console and paste them into `.env`:

- `CANDIDEX_CHROME_OAUTH_CLIENT_ID` — Chrome Extension client (used by `chrome.identity.getAuthToken`)
- `CANDIDEX_WEB_FLOW_OAUTH_CLIENT_ID` — Web application client (Opera, Edge, Brave, Vivaldi)

The official Chrome Web Store ZIP is built the same way: put the production IDs in `.env`, then `npm run package`. `.env` is gitignored and is not uploaded to Google — only the baked-in IDs inside `candidex.zip`.

### Load Unpacked Extension

1. Open your browser's extensions page: `chrome://extensions` in Chrome, Edge, Brave, or Vivaldi, and `opera://extensions` in Opera.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select `dist/candidex/browser`.
5. Pin or open Candidex from the browser toolbar.

### Local Watch & Workflow

```bash
npm run watch
```

After each rebuild, refresh the unpacked extension from your browser's extensions page.

When editing files under `src/extension/`, run `npm run build:extension` (or a full `npm run build`) before reloading the extension.

### Scripts

```bash
npm run start          # Start Angular dev server
npm run build          # Build Angular app + extension scripts
npm run build:extension # Build background.js and content.js only
npm run watch          # Rebuild Angular app on file changes
npm run watch:extension # Rebuild extension scripts on file changes
npm test               # Run unit tests
npm run package        # Build store ZIP (requires OAuth IDs in .env)
```

### Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Angular 22, signals, zoneless change detection |
| Extension | Chromium Manifest V3 |
| Storage | Google Sheets API v4 |
| Auth | Browser identity API + Google OAuth |
| Styling | Tailwind CSS 3 + SCSS |
| Icons | Lucide Angular |
| Typography | Inter, Plus Jakarta Sans |

### Project Structure

```txt
src/
|-- manifest.json              # Extension manifest
|-- extension/                 # Extension scripts (built with esbuild)
|   |-- background/            # Service worker modules
|   |-- content/
|   |   |-- overlay/           # Slide-out iframe panel
|   |   |-- capture/           # AI region select, review card, styles
|   |   |-- extraction/        # AI fallback chain
|   |   `-- messaging/         # Runtime + postMessage bridge
|   `-- shared/                # Shared prompts and message constants
|-- app/
|   |-- app.ts                 # Root component
|   |-- core/
|   |   |-- constants/         # Shared option and country constants
|   |   |-- repositories/      # Application data access
|   |   |-- services/          # Auth, Google Sheets, extension bridge, AI capture
|   |   `-- utils/             # Shared mapping helpers
|   `-- features/
|       |-- application/       # New application form
|       |-- dashboard/         # Dashboard view
|       `-- tracking/          # Response tracking view
`-- styles.scss                # Global styles
```

## Security Notes

- No source secrets are required.
- The extension requests only the permissions needed for auth, storage, active tab access, and UI injection.
- JavaScript runs from the extension bundle; no remote code is loaded.
- Application data stays in the user's Google account.
- AI keys and OAuth tokens use browser storage only (`chrome.storage.local` / `chrome.storage.session`), not Google Sheets.
- For **paid** providers (Claude, OpenAI, DeepSeek): use a **dedicated key** with a **spend limit** in the provider console — not your main production key.

## Roadmap

- Improve packaged release flow.
- Broaden test coverage on Edge, Brave, and Vivaldi.
- Investigate Firefox support.
- Improve accessibility and keyboard navigation.
- Add optional browser-store screenshots and documentation.

## License

[MIT](LICENSE)