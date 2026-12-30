# DESIGN.md: paulsonj.me

Design rules for this portfolio (V4.1). Read this before changing `css/style.css` or visible copy. This file is documentation only: `.assetsignore` keeps every `*.md` file out of the deployed site.

## Sources

These are third-party analyses on getdesign.md. Principles were adapted; no company's typefaces, palette, logos, artwork or page layouts were copied.

| Role | Reference | Taken from it |
|---|---|---|
| Primary | [Linear](https://getdesign.md/linear.app/design-md) | A ladder of surfaces, 1px borders, 8px controls and 12px cards, a lit top edge on dark panels, one scarce accent. Linear only documents a dark theme, so the light theme here uses soft cast shadows for the same job |
| Secondary | [Svelte](https://getdesign.md/svelte/design-md) | Serif carries meaning and sans carries mechanics, hierarchy from size and family, an approachable tone |
| Technical content | [GitHub](https://getdesign.md/github/design-md) | Comparison tables with a tinted header and thin row dividers, the same skeleton in light and dark |
| Limited | [WIRED](https://getdesign.md/wired/design-md) | Editorial headline type and screenshots as the story. Its square corners and ink rules were tried in V4 and dropped because the page read like a newspaper |

## Character

A software engineer's own site: precise in its controls, warm in its type and colour. Evidence (screenshots, dates, test counts, limitations) carries the page.

**The mount.** One device ties the page together: things that matter most sit on solid slate blue. The portrait stands on it and its head breaks the top edge, the featured project's screenshot is mounted on it, the Java summary uses it, and the page closes on it. Do not add a fifth, or it stops meaning anything.

## Layout

Each section takes the shape of its content. Do not give them one shared grid.

| Section | Shape | Background |
|---|---|---|
| Hero | Text beside the mounted portrait, facts strip below | `--bg` |
| Projects | One mounted feature, two cards, three quieter cards | `--bg-alt` |
| Career journey | Heading stays beside the timeline while it is read | `--bg` |
| Technical toolkit | One panel with six groups, then the comparison panel | `--bg-tint` |
| Education | Degree panel with two school entries beside it, then certificates in two full rows | `--bg` |
| Recent updates | Months side by side, compact | `--bg-alt` |
| Contact | Large serif question and a details panel | `--contact-bg` |

- A horizontal rule is used only between rows of the same list or table, never to open a section.
- Do not add height without a reason. Section padding is `--section-y`.

## Type

| Role | Family | Notes |
|---|---|---|
| Name, titles, project and role names | Fraunces 500 to 600 | The name tops out at 5.1rem |
| Everything else | Inter 400 to 600 | Sentence case, `--fs-label` for small labels |
| Code identifiers | System mono | Inside `<code>` only, never as a label style |

No italic word in a headline, no uppercase tracked labels, no section numbers.

## Colour

| Token | Light | Dark | Meaning |
|---|---|---|---|
| `--bg` / `--bg-alt` / `--bg-tint` | `#fafafa` / `#eff2f5` / `#e9eff3` | `#12151a` / `#171b22` / `#151e26` | Page and the two section bands. Neutral or cool, never cream |
| `--surface` to `--surface-3` | `#ffffff` to `#e2e8ed` | `#1d222b` to `#2f3743` | Cards, then insets, then hover |
| `--accent` / `--accent-soft` / `--accent-line` | `#2e5266` / `#e3ecf2` / `#6f8fa2` | `#7cb0cc` / `#22313c` / `#5f8ba3` | Can be used, or is selected |
| `--mount` | `#2e5266` | `#2b4a5b` | Solid slate behind the main evidence |
| `--warm` / `--plate` (copper) | `#8e5016` | `#e0a467` / `#94561a` | Current: availability, latest role, latest update, reading progress |

Copper marks what is current and nothing else. Text keeps 4.5:1 contrast. Outlined controls keep a 3:1 border.

The paper and sepia swatches in the ChapterWhen dialog are warm because they reproduce that product's reader themes.

## Radius and depth

- `--r-xs` 5px tags, `--r-sm` 7px chips and tabs, `--r-md` 8px buttons, `--r-lg` 12px cards, `--r-xl` 16px the feature, the portrait mount and dialogs. An inner corner is always smaller than the corner around it.
- `--shadow-1` at rest, `--shadow-2` on hover, `--shadow-3` for dialogs and the mobile menu only.
- No glass, blur or gradients. The contact panel is a plain white tint on the slate band.

## Components

- **Buttons:** one filled button per group. Secondary is outlined, quiet has no border.
- **Tinted links** open something on this site (a case study, the certificates). Plain links with an icon leave it.
- **Toolkit chips:** outlined and tinted with a count means it filters. Flat grey means there is nothing to open. Selected is solid slate.
- **Technology tags** on projects are small, flat and never interactive.
- **Grid/Matrix** is a segmented switch. Filters are tabs with a solid selected state.
- **Images** are real screenshots, certificates and the portrait. Never generated or mocked.

Rounded corners, cards, chips, shadows and hover effects are ordinary tools here. What to avoid is using them everywhere for no reason: identical card grids, a pill around every word, bento layouts, glass, glows, decorative icons, fake dashboards or statistics.

## Motion

Each animation shows where the reader is, what changed, or what they just did.

- Hero: the mount rises, the portrait and text settle, all within 750ms.
- Scrolling: short reveals, and the timeline spine follows the reading position.
- Hover: cards lift 3px, screenshots scale by under 2%, buttons change tone. Pressed controls shrink to 97%.
- Changes: the nav marker and the Grid/Matrix thumb slide, filtered cards enter in order, dialogs rise 14px, the theme cross-fades in 220ms.
- Theme button: the cross-fade overlay covers the page while it runs, so a press or release can land on the page instead of the button. `js/custom.js` activates the button on release in that case, so quick repeated presses each count once. Other controls do not respond until the fade ends. `scripts/tests/theme-toggle.test.mjs` covers this.
- Nothing loops except the résumé loading bar. No parallax, springs or scroll hijacking.
- CSS and browser APIs only. Hover lift uses `translate` and `scale`, because `transform` belongs to the reveals.
- Everything is off under `prefers-reduced-motion`. Keep its transition duration at `0s`: at `1ms` every property of every element animates and scripts measure a moving layout.

## Copy

- Say what was built, with what, and what it does not do yet.
- Plain sentences. No em dashes, slogans, or adjectives that cannot be checked.
- Numbers only when the project's source or the résumé supports them.
- Do not list a project before it exists.
