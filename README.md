# Paulson J: Portfolio

A fast, responsive developer portfolio for **Paulson J**, a Java Full Stack Developer and Software Developer. It presents professional experience, production and full-stack projects (featured by **ChapterWhen**), technical capabilities, education, verified certifications, résumé preview, and contact details in a recruiter-friendly single-page site.

## Features

- Dark-first design with Light, Dark, and System theme modes, set in self-hosted Fraunces and Inter. The design rules are in [`DESIGN.md`](DESIGN.md)
- Zero-framework static architecture using native HTML `<dialog>`, CSS Grid, inline SVG icons, and progressive-enhancement JavaScript
- Accessible sticky navigation with scroll-progress hairline, smooth scrolling, mobile drawer, visible `:focus-visible` states, and `prefers-reduced-motion` support
- Featured project showcase (**ChapterWhen**) with architecture case-study modal, progressive disclosure across 6 projects, and WebP-optimized visuals
- Experience timeline, a technical toolkit that filters projects and certificates, a certificate lightbox, and one-click email copy
- Résumé links are native PDF links that `custom.js` upgrades into a lazy-loaded preview dialog, so the résumé stays reachable when JavaScript is disabled, blocked, or slow to load
- SEO metadata, Open Graph/Twitter tags, Schema.org JSON-LD (`Person`), `robots.txt`, and `sitemap.xml` anchored on `https://paulsonj.me/`

## Tech stack

- HTML5 and CSS3 (custom design system, CSS Grid, `@starting-style`)
- Vanilla ES6+ JavaScript (native `<dialog>`, `IntersectionObserver`, Clipboard API)
- Inline SVG icons
- Cloudflare Workers Builds, served from `https://paulsonj.me/`

## Run locally

No build step or installation is required. Start a static server from the repository root:

```powershell
npx serve .
```

Or:

```powershell
python -m http.server 8000
```

Open the URL shown by the server, such as `http://localhost:3000` or `http://localhost:8000`.

## Verification

No build step or frontend runtime installation is required. To run the zero-dependency static integrity checks locally (Node.js 24+):

```powershell
npm run verify:site
```

To run the resume-sync verification suite:

```powershell
npm --prefix scripts/resume-sync test
npm --prefix scripts/resume-sync run verify
```

## Résumé synchronization

Portfolio résumé synchronization in [`.github/workflows/sync-resume.yml`](.github/workflows/sync-resume.yml) is **manual-only** (`workflow_dispatch`). Updates made in Reactive Resume are never automatically polled or pushed to `main`, allowing explicit review and master-résumé hash approval before publishing.

### Trigger via GitHub Actions UI

1. Open the repository **Actions** tab on GitHub and select **Sync Reactive Resume**.
2. Click **Run workflow** on `main`.
3. Optionally enable:
   - `force`: re-export the PDF and rebuild previews even if `updatedAt` is unchanged.
   - `dry_run`: run export and integrity validation without committing updated assets to `main`.

### Trigger via GitHub CLI

```powershell
gh workflow run sync-resume.yml
# Optional inputs:
gh workflow run sync-resume.yml -f force=true
gh workflow run sync-resume.yml -f dry_run=true
```

## Project structure

```text
.
├── index.html                 # Content, SEO metadata, structured data, and native dialogs
├── 404.html                   # Branded edge 404 recovery page
├── _headers                   # Cloudflare security headers, strict CSP, and cache rules
├── wrangler.jsonc             # Cloudflare Workers Static Assets configuration
├── css/style.css              # Responsive design system, layout, and motion tokens
├── js/custom.js               # Navigation, scroll progress, reveals, dialogs, and toast
├── fonts/                     # Self-hosted variable WOFF2 fonts (Inter & Fraunces)
├── img/                       # Optimized portrait, résumé preview, certificates, and project visuals
├── docs/                      # Authoritative PDF résumé
├── scripts/
│   ├── verify-site.mjs        # Zero-dependency static integrity & CSP hash validator
│   └── resume-sync/           # Manual Reactive Resume synchronization & tests
├── DESIGN.md                  # Design rules for future changes (not deployed)
├── robots.txt                 # Search-engine crawl rules
└── sitemap.xml                # Canonical page sitemap
```

## Deployment

The portfolio is automatically built and deployed via Cloudflare Workers Builds on pushes to `main`.
- **Public URL**: `https://paulsonj.me/` is the only public hostname. The secondary `workers.dev` hostname and Version/Preview URLs are disabled in `wrangler.jsonc` (`workers_dev` and `preview_urls` are `false`).
- **Deployment exclusions**: `.assetsignore` keeps repository tooling and metadata (`scripts/`, `.github/`, `.gitignore`, `.figma/`, `*.md`, `wrangler.jsonc`, planning files) out of the deployed asset set.

## License

Distributed under the [MIT License](LICENSE).
