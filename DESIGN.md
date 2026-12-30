# DESIGN.md: paulsonj.me

Design rules for this portfolio. Read this before changing `css/style.css` or visible copy. This file is documentation only: `.assetsignore` keeps every `*.md` file out of the deployed site.

## Sources

- **Foundation:** the [WIRED analysis](https://getdesign.md/wired/design-md) on getdesign.md. Taken from it: serif for reading and sans for structure, ink rules instead of cards, square corners, flat surfaces, a single link colour.
- **Secondary:** the [GitHub analysis](https://getdesign.md/github/design-md), only for dense technical content: shared hairlines, muted column labels, the same skeleton in light and dark.
- Not taken: either company's typefaces, palette, logos, artwork or page layouts.

## Character

A printed engineering record of one person's work. The site belongs to a graduate looking for a job, so it should never look like a product page. Evidence (screenshots, dates, test counts, limitations) carries the page. Decoration does not.

## Layout

- One axis. The first column is a third of the container (`--col`), the rest follows (`--axis`). Section titles, dates, toolkit columns, the parity table, education and certificates all line up on it.
- Every section opens with a 2px ink rule (`--rule`), a plain title, and at most one factual sentence.
- Below the rule each section takes the shape of its content: screenshots for projects, a dated spine for experience, a typeset index for the toolkit, rows for education, a dated list for updates. Do not turn them all into tiles.
- Corners are square. There are no shadows, gradients, blurs or translucent panels.

## Type

| Role | Family | Notes |
|---|---|---|
| Name, titles, project and role names | Fraunces 500 to 600 | Tight tracking at large sizes only |
| Everything else | Inter 400 to 600 | Labels are sentence case, `--fs-label` |
| Code identifiers | System mono | Inside `<code>` only, never as a label style |

Hierarchy comes from size, weight, line breaks and spacing. No italic word in a headline, no uppercase tracked labels, no section numbers.

## Colour

| Token | Light | Dark | Meaning |
|---|---|---|---|
| `--bg` / `--bg-alt` | `#fafafa` / `#eef0f3` | `#12151a` / `#181c23` | Page and alternate band. Neutral or cool, never cream |
| `--ink`, `--ink-soft`, `--muted` | | | The three text roles |
| `--accent` (slate blue) | `#2e5266` | `#7cb0cc` | Can be used, or is selected |
| `--warm` (copper) | `#8e5016` | `#e0a467` | Current: open to roles, latest job, latest update |

Do not use copper for anything that is not current. Text keeps 4.5:1 contrast. Control borders keep 3:1.

The paper and sepia swatches in the ChapterWhen dialog are warm because they reproduce that product's reader themes.

## Components

- **Links** are underlined at rest. An icon follows only when the link leaves the site.
- **Tabs** (filters, Grid/Matrix, case-study views) are text with a 2px underline when selected.
- **Buttons** are square, 44px tall, one filled button per group.
- **Toolkit entries** that filter are underlined and show a count. Entries without evidence behind them are plain muted text.
- **Images** are real screenshots, certificates and the portrait. Never generated or mocked.

## Motion

Each animation must show where the reader is, what changed, or what they just did.

- Kept: hero entrance (done within 700ms), section rule drawing in, reveals, timeline spine, nav indicator, filter, gallery, dialog, theme and menu transitions.
- Hover changes colour or line weight. Nothing lifts, scales or floats.
- Nothing loops except the résumé loading bar.
- CSS and browser APIs only. Everything is off under `prefers-reduced-motion`.

## Copy

- Say what was built, with what, and what it does not do yet.
- Plain sentences. No em dashes, slogans, or adjectives that cannot be checked.
- Numbers only when the project's source or the résumé supports them.
- Do not list a project before it exists.
