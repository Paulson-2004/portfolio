#!/usr/bin/env node
/**
 * Zero-dependency static integrity & security guardrail for paulsonj.me.
 * Verifies CSP inline-script hashes (scoped to root /*), local assets,
 * cache-busters, JS syntax, JSON-LD, sitemap entries, privacy invariants,
 * SVG symbols, and .assetsignore exclusions.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(THIS_DIR, '..');

function sha256Base64(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('base64');
}

export function inspectLineEndings(text) {
  const hasCrlf = text.includes('\r\n');
  const withoutCrlf = text.replace(/\r\n/g, '');
  const hasBareCr = withoutCrlf.includes('\r');
  const hasBareLf = withoutCrlf.includes('\n');
  const isMixed = hasBareCr || (hasCrlf && hasBareLf);
  return { hasCrlf, isMixed };
}

export function extractThemeInlineScript(html, relPath, reporter) {
  const matches = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)];
  const themeMatches = matches.filter((m) => m[1].includes('portfolio_theme_v1'));
  if (themeMatches.length !== 1) {
    reporter.fail('CSP inline script', `${relPath} expected 1 theme init <script>, found ${themeMatches.length}.`);
    return null;
  }
  return themeMatches[0][1];
}

export function parseCspDirectives(cspHeader) {
  const directives = new Map();
  for (const rawPart of cspHeader.split(';')) {
    const part = rawPart.trim();
    if (!part) continue;
    const tokens = part.split(/\s+/);
    const name = tokens[0].toLowerCase();
    directives.set(name, tokens.slice(1));
  }
  return directives;
}

/**
 * Parses Cloudflare `_headers` into ordered rule blocks:
 * { rule: string, headers: Array<{ name: string, value: string }>, detaches: string[] }.
 */
export function parseCloudflareHeaders(headersText) {
  const blocks = [];
  let current = null;

  for (const rawLine of headersText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!/^\s/.test(rawLine)) {
      current = { rule: trimmed, headers: [], detaches: [] };
      blocks.push(current);
      continue;
    }

    if (!current) continue;
    if (trimmed.startsWith('!')) {
      current.detaches.push(trimmed.slice(1).trim().toLowerCase());
      continue;
    }

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const name = trimmed.slice(0, colonIdx).trim();
    const value = trimmed.slice(colonIdx + 1).trim();
    current.headers.push({ name, value });
  }

  return blocks;
}

export function extractRootCspFromHeaders(headersText, reporter) {
  const blocks = parseCloudflareHeaders(headersText);
  const rootBlocks = blocks.filter((b) => b.rule === '/*');

  if (rootBlocks.length === 0) {
    reporter.fail('CSP header', '_headers is missing the root "/*" rule block.');
    return null;
  }
  if (rootBlocks.length > 1) {
    reporter.fail('CSP header', `_headers defines ${rootBlocks.length} duplicate root "/*" rule blocks.`);
    return null;
  }

  const cspHeaders = rootBlocks[0].headers.filter((h) => h.name.toLowerCase() === 'content-security-policy');
  if (cspHeaders.length === 0) {
    reporter.fail('CSP header', '_headers root "/*" block is missing a Content-Security-Policy directive.');
    return null;
  }
  if (cspHeaders.length > 1) {
    reporter.fail('CSP header', `_headers root "/*" block declares ${cspHeaders.length} Content-Security-Policy headers.`);
    return null;
  }

  return { rootCsp: cspHeaders[0].value, blocks };
}

/**
 * Strips CSS block comments outside single/double-quoted strings so
 * comment-like substrings inside quoted URLs are preserved intact.
 */
export function stripCssComments(cssText) {
  let out = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < cssText.length; i += 1) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (inSingle || inDouble) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      const closeIdx = cssText.indexOf('*/', i + 2);
      if (closeIdx === -1) break;
      out += ' ';
      i = closeIdx + 1;
      continue;
    }

    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    out += ch;
  }

  return out;
}

export function extractCssUrls(cssText) {
  const stripped = stripCssComments(cssText);
  const refs = [];
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi;
  for (const m of stripped.matchAll(urlRe)) {
    const ref = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (ref) refs.push(ref);
  }
  return refs;
}

function decodeBasicHtmlEntities(value) {
  const ENTITY_MAP = {
    quot: '"',
    '#34': '"',
    '#x22': '"',
    apos: "'",
    '#39': "'",
    amp: '&',
  };
  return value.replace(/&(quot|#34|#x22|apos|#39|amp);/gi, (full, key) => ENTITY_MAP[key.toLowerCase()] ?? full);
}

export function extractDataGalleryPayloads(html) {
  const payloads = [];
  const attrRe = /<[a-z0-9-]+\b[^>]*?\sdata-gallery\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const m of html.matchAll(attrRe)) {
    const rawAttr = m[1] !== undefined ? decodeBasicHtmlEntities(m[1]) : m[2];
    payloads.push(rawAttr);
  }
  return payloads;
}

export function validateSitemapXml(sitemapXml, reporter) {
  const hasUrlset = /<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemapXml);
  if (!hasUrlset) {
    reporter.fail('Sitemap', 'sitemap.xml must declare a valid <urlset> with Sitemaps 0.9 namespace.');
    return [];
  }

  const locMatches = [...sitemapXml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi)];
  if (locMatches.length === 0) {
    reporter.fail('Sitemap', 'sitemap.xml must contain at least one <loc> entry.');
    return [];
  }

  const validUrls = [];
  for (const [idx, match] of locMatches.entries()) {
    const rawLoc = match[1].trim();
    if (!rawLoc) {
      reporter.fail('Sitemap', `sitemap.xml <loc> #${idx + 1} is empty.`);
      continue;
    }
    let parsed;
    try {
      parsed = new URL(rawLoc);
    } catch {
      reporter.fail('Sitemap', `sitemap.xml <loc> #${idx + 1} is malformed: "${rawLoc}".`);
      continue;
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'paulsonj.me' ||
      parsed.port !== '' ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      reporter.fail('Sitemap', `sitemap.xml <loc> #${idx + 1} must use canonical origin https://paulsonj.me (got "${rawLoc}").`);
      continue;
    }
    validUrls.push(parsed.toString());
  }

  const lastmodMatches = [...sitemapXml.matchAll(/<lastmod\b[^>]*>([\s\S]*?)<\/lastmod>/gi)];
  if (lastmodMatches.length === 0) {
    reporter.fail('Sitemap', 'sitemap.xml is missing a <lastmod> element.');
  } else {
    for (const [idx, m] of lastmodMatches.entries()) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(m[1].trim())) {
        reporter.fail('Sitemap', `sitemap.xml <lastmod> #${idx + 1} must use YYYY-MM-DD format.`);
      }
    }
  }

  if (validUrls.length === locMatches.length && lastmodMatches.length > 0) {
    reporter.pass('Sitemap', `${validUrls.length} canonical URL(s) verified`);
  }
  return validUrls;
}

const PROTECTED_PHONE_RE = /(?<!\d)(?:\+?91[\s.-]*)?93609[\s.-]*58479(?!\d)/;
const STATIC_HTML_TEL_RE = /\bhref\s*=\s*["']tel:/i;
const STATIC_JS_TEL_RE = /["']tel:\+?\d/i;

export function containsProtectedPhonePattern(text, { isHtml = false } = {}) {
  if (PROTECTED_PHONE_RE.test(text)) return true;
  if (isHtml && STATIC_HTML_TEL_RE.test(text)) return true;
  if (!isHtml && STATIC_JS_TEL_RE.test(text)) return true;
  return false;
}

export function isExternalOrIgnoredRef(ref) {
  return (
    !ref ||
    ref.startsWith('#') ||
    ref.startsWith('data:') ||
    ref.startsWith('mailto:') ||
    ref.startsWith('tel:') ||
    /^https?:\/\//i.test(ref)
  );
}

export function normalizeTokenList(raw) {
  return [...new Set(String(raw || '').toLowerCase().split(/\s+/).filter(Boolean))].sort().join(' ');
}

export function extractProjectMatrixParity(indexHtml) {
  const dialogIds = new Set([...indexHtml.matchAll(/<dialog\b[^>]*\bid="([^"]+)"/gi)].map((m) => m[1]));

  const cardMatches = [...indexHtml.matchAll(/<article\b([^>]*\bclass="[^"]*\bproject-card\b[^"]*"[^>]*)>([\s\S]*?)<\/article>/gi)];
  const cards = cardMatches.map((m) => {
    const attrs = m[1];
    const body = m[2];
    const id = attrs.match(/\bdata-project-id="([^"]+)"/i)?.[1] || '';
    const categories = normalizeTokenList(attrs.match(/\bdata-category="([^"]*)"/i)?.[1] || '');
    const skills = normalizeTokenList(attrs.match(/\bdata-skills="([^"]*)"/i)?.[1] || '');
    const dialogs = [...new Set([...body.matchAll(/\bdata-dialog-open="([^"]+)"/gi)].map((d) => d[1]))];
    return { id, categories, skills, dialogs };
  });

  const matrixSectionMatch = indexHtml.match(/<div\b[^>]*\bid="project-matrix-wrap"[^>]*>([\s\S]*?)<\/table>/i);
  const matrixHtml = matrixSectionMatch ? matrixSectionMatch[1] : '';
  const rowMatches = [...matrixHtml.matchAll(/<tr\b([^>]*\bdata-project-id="[^"]*"[^>]*)>([\s\S]*?)<\/tr>/gi)];
  const rows = rowMatches.map((m) => {
    const attrs = m[1];
    const body = m[2];
    const id = attrs.match(/\bdata-project-id="([^"]+)"/i)?.[1] || '';
    const categories = normalizeTokenList(attrs.match(/\bdata-category="([^"]*)"/i)?.[1] || '');
    const skills = normalizeTokenList(attrs.match(/\bdata-skills="([^"]*)"/i)?.[1] || '');
    const dialogs = [...new Set([...body.matchAll(/\bdata-dialog-open="([^"]+)"/gi)].map((d) => d[1]))];
    return { id, categories, skills, dialogs };
  });

  return { dialogIds, cards, rows };
}

export function validateProjectMatrixConsistency(indexHtml, reporter, { expectedProjects = 6 } = {}) {
  const { dialogIds, cards, rows } = extractProjectMatrixParity(indexHtml);
  let parityOk = true;
  const fail = (label, detail) => {
    parityOk = false;
    reporter.fail(label, detail);
  };

  if (expectedProjects > 0 && cards.length !== expectedProjects) {
    fail('Project cards', `Expected ${expectedProjects} project cards in #project-grid, found ${cards.length}.`);
  }
  if (expectedProjects > 0 && rows.length !== expectedProjects) {
    fail('Project matrix', `Expected ${expectedProjects} project rows in #project-matrix-wrap, found ${rows.length}.`);
  }
  if (cards.length !== rows.length) {
    fail('Project matrix parity', `Card count (${cards.length}) does not match Matrix row count (${rows.length}).`);
  }

  const cardIds = new Set();
  for (const [idx, card] of cards.entries()) {
    if (!card.id) {
      fail('Project card ID', `Project card #${idx + 1} is missing data-project-id.`);
    } else if (cardIds.has(card.id)) {
      fail('Project card ID', `Duplicate project card data-project-id "${card.id}".`);
    } else {
      cardIds.add(card.id);
    }
    for (const dlgId of card.dialogs) {
      if (!dialogIds.has(dlgId)) {
        fail('Project card dialog', `Card "${card.id || idx + 1}" targets missing dialog "#${dlgId}".`);
      }
    }
  }

  const rowIds = new Set();
  for (const [idx, row] of rows.entries()) {
    if (!row.id) {
      fail('Project matrix ID', `Matrix row #${idx + 1} is missing data-project-id.`);
    } else if (rowIds.has(row.id)) {
      fail('Project matrix ID', `Duplicate Matrix row data-project-id "${row.id}".`);
    } else {
      rowIds.add(row.id);
    }
    if (!cardIds.has(row.id)) {
      fail('Project matrix orphan', `Orphaned Matrix row "${row.id}" has no matching project card.`);
    }
    for (const dlgId of row.dialogs) {
      if (!dialogIds.has(dlgId)) {
        fail('Project matrix dialog', `Matrix row "${row.id || idx + 1}" targets missing dialog "#${dlgId}".`);
      }
    }
  }

  const pairCount = Math.min(cards.length, rows.length);
  for (let i = 0; i < pairCount; i += 1) {
    const card = cards[i];
    const row = rows[i];
    if (card.id !== row.id) {
      fail('Project matrix order', `Position ${i + 1} order mismatch: card "${card.id}" vs Matrix row "${row.id}".`);
      continue;
    }
    if (card.categories !== row.categories) {
      fail('Project matrix categories', `Category mismatch on "${card.id}": card="${card.categories}" vs matrix="${row.categories}".`);
    }
    if (card.skills !== row.skills) {
      fail('Project matrix skills', `Skill mismatch on "${card.id}": card="${card.skills}" vs matrix="${row.skills}".`);
    }
    if (card.dialogs.join(',') !== row.dialogs.join(',')) {
      fail('Project matrix dialog link', `Dialog mismatch on "${card.id}": card="${card.dialogs.join(',')}" vs matrix="${row.dialogs.join(',')}".`);
    }
  }

  if (parityOk && cards.length > 0) {
    reporter.pass('Project matrix parity', `${cards.length} cards and ${rows.length} Matrix rows verified in sync`);
  }
}

export function runSiteVerification({
  repoRoot = DEFAULT_REPO_ROOT,
  strictEol = false,
  platform = process.platform,
  minGalleries = 6,
  expectedProjects = 6,
} = {}) {
  const passes = [];
  const warnings = [];
  const failures = [];

  const reporter = {
    pass(label, detail = '') {
      passes.push(detail ? `${label}: ${detail}` : label);
    },
    warn(label, detail) {
      warnings.push(`${label}: ${detail}`);
    },
    fail(label, detail) {
      failures.push(`${label}: ${detail}`);
    },
  };

  function readUtf8(relPath) {
    const fullPath = path.join(repoRoot, relPath);
    if (!fs.existsSync(fullPath)) {
      reporter.fail('Missing file', `${relPath} does not exist.`);
      return null;
    }
    return fs.readFileSync(fullPath, 'utf8');
  }

  function checkLocalAssetPath(ref, baseDirRel, sourceFile) {
    const cleanRef = ref.trim().split('#')[0].split('?')[0];
    if (!cleanRef || isExternalOrIgnoredRef(cleanRef)) return true;

    const targetPath = cleanRef.startsWith('/')
      ? path.join(repoRoot, cleanRef.slice(1))
      : path.resolve(repoRoot, baseDirRel, cleanRef);

    if (!fs.existsSync(targetPath)) {
      reporter.fail('Missing asset', `${sourceFile} references missing path "${ref}" (resolved: ${path.relative(repoRoot, targetPath)}).`);
      return false;
    }
    return true;
  }

  function checkCspAndHeaders() {
    const headersText = readUtf8('_headers');
    const indexHtml = readUtf8('index.html');
    const notFoundHtml = readUtf8('404.html');
    if (!headersText || !indexHtml || !notFoundHtml) return;

    const rootResult = extractRootCspFromHeaders(headersText, reporter);
    if (!rootResult) return;
    const { rootCsp, blocks } = rootResult;

    const directives = parseCspDirectives(rootCsp);
    const scriptSrc = directives.get('script-src') || [];
    const cspHashes = scriptSrc
      .map((tok) => tok.match(/^'sha256-([^']+)'$/)?.[1])
      .filter(Boolean);
    if (!cspHashes.length) {
      reporter.fail('CSP header', '_headers root "/*" CSP script-src does not declare a sha256 inline-script hash.');
      return;
    }

    for (const [dirName, expectedToken] of [
      ['default-src', "'none'"],
      ['connect-src', "'self'"],
      ['object-src', "'none'"],
      ['frame-ancestors', "'none'"],
    ]) {
      const tokens = directives.get(dirName) || [];
      if (tokens.length !== 1 || tokens[0] !== expectedToken) {
        reporter.fail('CSP hardening', `_headers root CSP "${dirName}" must be strictly "${expectedToken}" (got "${tokens.join(' ')}").`);
      }
    }

    const hasAnalyticsOrigin = scriptSrc.some((tok) => {
      try {
        const parsed = new URL(tok);
        return parsed.protocol === 'https:' && parsed.hostname === 'static.cloudflareinsights.com' && parsed.port === '' && tok === parsed.origin;
      } catch {
        return false;
      }
    });
    if (!hasAnalyticsOrigin) {
      reporter.fail('Cloudflare Analytics CSP', '_headers root script-src must include exact origin https://static.cloudflareinsights.com.');
    }

    const pdfBlock = blocks.find((b) => b.rule === '/docs/Paulson_J_Resume.pdf');
    const pdfCspHeader = pdfBlock?.headers.find((h) => h.name.toLowerCase() === 'content-security-policy');
    const pdfObjectTokens = pdfCspHeader ? (parseCspDirectives(pdfCspHeader.value).get('object-src') || []) : [];
    if (!pdfBlock || pdfObjectTokens.length !== 1 || pdfObjectTokens[0] !== "'self'") {
      reporter.fail('PDF CSP override', '_headers is missing /docs/Paulson_J_Resume.pdf object-src \'self\' override.');
    }

    const extracted = [];
    for (const [relPath, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
      const scriptBody = extractThemeInlineScript(html, relPath, reporter);
      if (scriptBody === null) continue;

      const eol = inspectLineEndings(scriptBody);
      if (eol.isMixed) {
        reporter.fail('CSP EOL consistency', `${relPath} inline theme script contains mixed line endings.`);
        continue;
      }

      const rawHash = sha256Base64(scriptBody);
      const lfText = scriptBody.replace(/\r\n/g, '\n');
      const lfHash = sha256Base64(lfText);
      extracted.push({ relPath, lfText, eol, rawHash, lfHash });

      if (cspHashes.includes(rawHash) && !eol.hasCrlf) {
        reporter.pass(`CSP hash (${relPath})`, `sha256-${rawHash} matches _headers root /* (LF)`);
      } else if (eol.hasCrlf && platform === 'win32' && !strictEol && cspHashes.includes(lfHash)) {
        reporter.warn(
          `CSP EOL (${relPath})`,
          `Working-tree CRLF checkout yields sha256-${rawHash}; LF normalized hash sha256-${lfHash} matches _headers root /*.`,
        );
      } else {
        reporter.fail(
          `CSP hash mismatch (${relPath})`,
          `Exact script SHA-256 is sha256-${rawHash} (LF: sha256-${lfHash}), expected one of [${cspHashes.map((h) => `sha256-${h}`).join(', ')}].`,
        );
      }
    }

    if (extracted.length === 2 && extracted[0].lfText !== extracted[1].lfText) {
      reporter.fail('Theme script parity', 'Inline theme scripts in index.html and 404.html have diverged.');
    } else if (extracted.length === 2) {
      reporter.pass('Theme script parity', 'index.html and 404.html share identical theme script.');
    }
  }

  function checkAssetsAndGalleries() {
    const indexHtml = readUtf8('index.html');
    const notFoundHtml = readUtf8('404.html');
    const styleCss = readUtf8('css/style.css');
    if (!indexHtml || !notFoundHtml || !styleCss) return;

    let checkedCount = 0;

    for (const [relPath, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
      const attrMatches = html.matchAll(/\b(?:href|src|data-src)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi);
      for (const m of attrMatches) {
        const val = (m[1] ?? m[2] ?? '').trim();
        if (isExternalOrIgnoredRef(val)) continue;
        checkedCount += 1;
        checkLocalAssetPath(val, '.', relPath);
      }

      const srcsetMatches = html.matchAll(/\b(?:srcset|data-srcset)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi);
      for (const m of srcsetMatches) {
        const rawSet = m[1] ?? m[2] ?? '';
        for (const candidate of rawSet.split(',')) {
          const urlPart = candidate.trim().split(/\s+/)[0];
          if (!urlPart || isExternalOrIgnoredRef(urlPart)) continue;
          checkedCount += 1;
          checkLocalAssetPath(urlPart, '.', relPath);
        }
      }
    }

    const galleryPayloads = extractDataGalleryPayloads(indexHtml);
    if (galleryPayloads.length < minGalleries) {
      reporter.fail('Gallery metadata', `Expected at least ${minGalleries} data-gallery payloads in index.html, found ${galleryPayloads.length}.`);
    }
    for (const [idx, rawJson] of galleryPayloads.entries()) {
      let slides;
      try {
        slides = JSON.parse(rawJson);
      } catch (err) {
        reporter.fail('Gallery JSON', `Invalid JSON in gallery #${idx + 1}: ${err.message}`);
        continue;
      }
      if (!Array.isArray(slides) || slides.length === 0) {
        reporter.fail('Gallery JSON', `Gallery #${idx + 1} must be a non-empty array.`);
        continue;
      }
      for (const slide of slides) {
        if (!slide?.src) {
          reporter.fail('Gallery slide', `Gallery #${idx + 1} has a slide missing "src".`);
          continue;
        }
        checkedCount += 1;
        checkLocalAssetPath(slide.src, '.', `index.html (gallery #${idx + 1})`);
      }
    }

    for (const ref of extractCssUrls(styleCss)) {
      if (isExternalOrIgnoredRef(ref)) continue;
      checkedCount += 1;
      checkLocalAssetPath(ref, 'css', 'css/style.css');
    }

    reporter.pass('Local assets & galleries', `${checkedCount} local asset references verified`);
  }

  function checkCacheBustingAndResumeSync() {
    const indexHtml = readUtf8('index.html');
    const notFoundHtml = readUtf8('404.html');
    const manifestRaw = readUtf8('.github/resume-sync/manifest.json');
    if (!indexHtml || !notFoundHtml || !manifestRaw) return;

    const idxCss = indexHtml.match(/href="css\/style\.css\?v=([^"]+)"/)?.[1];
    const idxJs = indexHtml.match(/src="js\/custom\.js\?v=([^"]+)"/)?.[1];
    const errCss = notFoundHtml.match(/href="\/css\/style\.css\?v=([^"]+)"/)?.[1];
    const errJs = notFoundHtml.match(/src="\/js\/custom\.js\?v=([^"]+)"/)?.[1];

    if (!idxCss || !idxJs || !errCss || !errJs) {
      reporter.fail('Cache-busting', 'Missing ?v= query parameter on style.css or custom.js in index.html or 404.html.');
    } else if (idxCss !== errCss || idxJs !== errJs) {
      reporter.fail('Cache-busting parity', `Version mismatch between index.html (css=${idxCss}, js=${idxJs}) and 404.html (css=${errCss}, js=${errJs}).`);
    } else {
      reporter.pass('Cache-busting parity', `css?v=${idxCss}, js?v=${idxJs} matched across index.html and 404.html`);
    }

    let manifest;
    try {
      manifest = JSON.parse(manifestRaw);
    } catch (err) {
      reporter.fail('Resume manifest', `Invalid JSON in .github/resume-sync/manifest.json: ${err.message}`);
      return;
    }

    const ver = manifest?.sync?.shortVersion;
    if (!ver) {
      reporter.fail('Resume manifest', 'Missing sync.shortVersion in .github/resume-sync/manifest.json.');
      return;
    }

    const pdfRefs = [...indexHtml.matchAll(/href="docs\/Paulson_J_Resume\.pdf\?v=([^"]+)"/g)].map((m) => m[1]);
    const webpRefs = [...indexHtml.matchAll(/data-srcset="img\/resume-preview\.webp\?v=([^"]+)"/g)].map((m) => m[1]);
    const jpgRefs = [...indexHtml.matchAll(/data-src="img\/resume-preview\.jpg\?v=([^"]+)"/g)].map((m) => m[1]);

    if (pdfRefs.length !== 2 || webpRefs.length !== 1 || jpgRefs.length !== 1) {
      reporter.fail(
        'Resume-sync markup contract',
        `Expected 2 PDF, 1 WebP, and 1 JPG versioned refs in #resumeModal (got pdf=${pdfRefs.length}, webp=${webpRefs.length}, jpg=${jpgRefs.length}).`,
      );
    } else if ([...pdfRefs, ...webpRefs, ...jpgRefs].some((v) => v !== ver)) {
      reporter.fail('Resume-sync version mismatch', `Resume asset ?v= tags do not all match manifest shortVersion "${ver}".`);
    } else {
      reporter.pass('Resume-sync consistency', `All 4 #resumeModal references match manifest ${ver}`);
    }

    const sourceUpdatedAt = manifest?.source?.updatedAt;
    const parsedSourceMs = typeof sourceUpdatedAt === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(sourceUpdatedAt)
      ? Date.parse(sourceUpdatedAt)
      : Number.NaN;
    if (Number.isNaN(parsedSourceMs)) {
      reporter.fail('Resume freshness manifest', 'Missing or invalid source.updatedAt in .github/resume-sync/manifest.json.');
    } else {
      const expectedIso = new Date(parsedSourceMs).toISOString().slice(0, 10);
      const expectedDisplay = new Intl.DateTimeFormat('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(parsedSourceMs));
      const rawFreshnessIds = [...indexHtml.matchAll(/(?<![a-zA-Z0-9_-])id="resume-sync-date"/g)];
      const timeMatches = [...indexHtml.matchAll(/<time\b[^>]*\bid="resume-sync-date"[^>]*datetime="([^"]*)"[^>]*>([\s\S]*?)<\/time>/g)];
      if (rawFreshnessIds.length !== 1 || timeMatches.length !== 1) {
        reporter.fail(
          'Resume freshness markup',
          `Expected exactly 1 valid #resume-sync-date <time> element in index.html (found id=${rawFreshnessIds.length}, time=${timeMatches.length}).`,
        );
      } else if (timeMatches[0][1] !== expectedIso || timeMatches[0][2].trim() !== expectedDisplay) {
        reporter.fail(
          'Resume freshness mismatch',
          `#resume-sync-date (${timeMatches[0][1]} / "${timeMatches[0][2].trim()}") does not match manifest source.updatedAt (${expectedIso} / "${expectedDisplay}").`,
        );
      } else {
        reporter.pass('Resume freshness', `#resume-sync-date matches manifest source.updatedAt (${expectedIso})`);
      }
    }
  }

  function collectJsFiles(dirRel) {
    const fullDir = path.join(repoRoot, dirRel);
    if (!fs.existsSync(fullDir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const rel = path.join(dirRel, entry.name);
      if (entry.isDirectory()) {
        results.push(...collectJsFiles(rel));
      } else if (/\.(?:js|mjs)$/i.test(entry.name)) {
        results.push(rel);
      }
    }
    return results;
  }

  function checkJsSyntax() {
    const jsFiles = [...collectJsFiles('js'), ...collectJsFiles('scripts')];
    if (!jsFiles.length) {
      reporter.fail('JS syntax', 'No JS files found to check.');
      return;
    }
    for (const relPath of jsFiles) {
      try {
        execFileSync(process.execPath, ['--check', path.join(repoRoot, relPath)], {
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        reporter.fail('JS syntax', `${relPath} failed syntax check: ${err.stderr?.toString() || err.message}`);
      }
    }
    reporter.pass('JS syntax', `${jsFiles.length} JS/MJS file(s) passed node --check`);
  }

  function checkJsonLdAndSitemap() {
    const indexHtml = readUtf8('index.html');
    const sitemapXml = readUtf8('sitemap.xml');
    if (indexHtml) {
      const ldMatches = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
      if (ldMatches.length !== 1) {
        reporter.fail('JSON-LD', `Expected 1 JSON-LD block in index.html, found ${ldMatches.length}.`);
      } else {
        try {
          const parsed = JSON.parse(ldMatches[0][1]);
          if (parsed['@type'] !== 'Person' || parsed.url !== 'https://paulsonj.me/') {
            reporter.fail('JSON-LD', 'JSON-LD must define @type "Person" with url "https://paulsonj.me/".');
          } else if ('telephone' in parsed) {
            reporter.fail('Privacy invariant', 'JSON-LD must not expose a public "telephone" property.');
          } else {
            reporter.pass('JSON-LD', 'Valid Person structured data anchored on https://paulsonj.me/');
          }
        } catch (err) {
          reporter.fail('JSON-LD', `JSON parse error: ${err.message}`);
        }
      }
    }

    if (sitemapXml) {
      validateSitemapXml(sitemapXml, reporter);
    }
  }

  function checkPrivacyAndHygiene() {
    const indexHtml = readUtf8('index.html');
    const notFoundHtml = readUtf8('404.html');
    const customJs = readUtf8('js/custom.js');
    const sitemapXml = readUtf8('sitemap.xml');
    const assetsIgnore = readUtf8('.assetsignore');
    if (!indexHtml || !notFoundHtml || !customJs || !sitemapXml || !assetsIgnore) return;

    const privacyTargets = [
      { relPath: 'index.html', content: indexHtml, isHtml: true },
      { relPath: '404.html', content: notFoundHtml, isHtml: true },
      { relPath: 'js/custom.js', content: customJs, isHtml: false },
      { relPath: 'sitemap.xml', content: sitemapXml, isHtml: true },
    ];
    for (const target of privacyTargets) {
      if (containsProtectedPhonePattern(target.content, { isHtml: target.isHtml })) {
        reporter.fail('Privacy invariant failed', `a protected phone-number pattern was found in ${target.relPath}.`);
      }
    }
    reporter.pass('Privacy invariant', 'No protected phone-number patterns in index.html, 404.html, js/custom.js, or sitemap.xml');

    const ids = [...indexHtml.matchAll(/(?<![a-zA-Z0-9_-])id="([^"]+)"/g)].map((m) => m[1]);
    const seen = new Set();
    const dupes = new Set();
    for (const id of ids) {
      if (seen.has(id)) dupes.add(id);
      seen.add(id);
    }
    if (dupes.size) {
      reporter.fail('Duplicate IDs', `index.html has duplicate element IDs: ${[...dupes].join(', ')}`);
    } else {
      reporter.pass('DOM IDs', `${ids.length} unique element IDs in index.html`);
    }

    const brokenAnchors = [...indexHtml.matchAll(/\bhref="#([^"]+)"/g)]
      .map((m) => m[1])
      .filter((id) => !id.startsWith('icon-') && !seen.has(id));
    if (brokenAnchors.length) {
      reporter.fail('Internal anchors', `index.html links to missing anchor ID(s): ${[...new Set(brokenAnchors)].join(', ')}`);
    } else {
      reporter.pass('Internal anchors', 'All internal #anchor references resolve cleanly in index.html');
    }

    const certVerifyTag = indexHtml.match(/<a[^>]*id="cert-lb-verify"[^>]*>/i)?.[0] || '';
    if (/\bhref=/i.test(certVerifyTag)) {
      reporter.fail('Lightbox verify link', '#cert-lb-verify should not declare a hardcoded placeholder href in initial HTML.');
    } else {
      reporter.pass('Lightbox verify link', '#cert-lb-verify initializes cleanly without a placeholder href');
    }

    const definedSymbols = [...indexHtml.matchAll(/<symbol\s+id="([^"]+)"/g)].map((m) => m[1]);
    const usedSymbols = new Set([
      ...[...indexHtml.matchAll(/<use\s+href="#([^"]+)"/g)].map((m) => m[1]),
      ...[...notFoundHtml.matchAll(/<use\s+href="#([^"]+)"/g)].map((m) => m[1]),
      ...[...customJs.matchAll(/#icon-[a-z0-9-]+/gi)].map((m) => m[0].slice(1)),
    ]);
    const missingSymbols = [...usedSymbols].filter((id) => !definedSymbols.includes(id));
    const unusedSymbols = definedSymbols.filter((id) => !usedSymbols.has(id));
    if (missingSymbols.length) {
      reporter.fail('SVG symbols', `Missing <symbol> definitions: ${missingSymbols.join(', ')}`);
    } else if (unusedSymbols.length) {
      reporter.fail('SVG symbols', `Unused <symbol> definitions in index.html: ${unusedSymbols.join(', ')}`);
    } else {
      reporter.pass('SVG symbols', `${definedSymbols.length} symbols defined, 0 missing, 0 unused`);
    }

    const ignoreLines = assetsIgnore.split(/\r?\n/).map((l) => l.trim());
    for (const requiredIgnore of ['scripts/', 'package.json', '.gitignore', '.figma/', '*.md']) {
      if (!ignoreLines.includes(requiredIgnore)) {
        reporter.fail('Assetsignore', `.assetsignore must include "${requiredIgnore}" to keep CI/tooling private.`);
      }
    }
    reporter.pass('Assetsignore', 'scripts/, package.json, .gitignore, .figma/ and Markdown docs excluded from public Cloudflare assets');

    // The portfolio is served only from the custom domain; the secondary workers.dev hostname
    // (and Version/Preview URLs) must stay disabled in the deployed Worker configuration.
    const wranglerText = readUtf8('wrangler.jsonc');
    if (wranglerText) {
      const stripped = wranglerText.replace(/^\s*\/\/.*$/gm, '');
      const notDisabled = ['workers_dev', 'preview_urls'].filter(
        (key) => !new RegExp(`"${key}"\\s*:\\s*false\\b`).test(stripped),
      );
      if (notDisabled.length) {
        reporter.fail('Worker hostnames', `wrangler.jsonc must set ${notDisabled.map((k) => `"${k}": false`).join(' and ')} so the portfolio is served only from the custom domain.`);
      } else {
        reporter.pass('Worker hostnames', 'wrangler.jsonc disables workers.dev and Version/Preview URLs');
      }
    }
  }

  function checkProjectMatrixConsistency() {
    const indexHtml = readUtf8('index.html');
    if (!indexHtml) return;
    validateProjectMatrixConsistency(indexHtml, reporter, { expectedProjects });
  }

  checkCspAndHeaders();
  checkAssetsAndGalleries();
  checkCacheBustingAndResumeSync();
  checkProjectMatrixConsistency();
  checkJsSyntax();
  checkJsonLdAndSitemap();
  checkPrivacyAndHygiene();

  return { ok: failures.length === 0, passes, warnings, failures };
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  const strictEol = process.argv.includes('--strict-eol');
  const result = runSiteVerification({ repoRoot: DEFAULT_REPO_ROOT, strictEol });
  for (const msg of result.passes) console.log(`PASS  ${msg}`);
  for (const msg of result.warnings) console.warn(`WARN  ${msg}`);
  for (const msg of result.failures) console.error(`FAIL  ${msg}`);
  console.log(`\nSummary: ${result.passes.length} passed, ${result.warnings.length} warning(s), ${result.failures.length} failed.`);
  process.exit(result.ok ? 0 : 1);
}
