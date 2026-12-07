#!/usr/bin/env node
/**
 * Zero-dependency static integrity & security guardrail for paulsonj.me.
 * Verifies CSP inline-script hashes, local assets, cache-busters, JS syntax,
 * JSON-LD validity, privacy invariants, SVG symbols, and .assetsignore rules.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..');
const STRICT_EOL = process.argv.includes('--strict-eol');

const failures = [];
const warnings = [];
const passes = [];

function pass(label, detail = '') {
  passes.push(detail ? `${label}: ${detail}` : label);
}

function warn(label, detail) {
  warnings.push(`${label}: ${detail}`);
}

function fail(label, detail) {
  failures.push(`${label}: ${detail}`);
}

function readUtf8(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    fail('Missing file', `${relPath} does not exist.`);
    return null;
  }
  return fs.readFileSync(fullPath, 'utf8');
}

function sha256Base64(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('base64');
}

function inspectLineEndings(text) {
  const hasCrlf = text.includes('\r\n');
  const withoutCrlf = text.replace(/\r\n/g, '');
  const hasBareCr = withoutCrlf.includes('\r');
  const hasBareLf = withoutCrlf.includes('\n');
  const isMixed = hasBareCr || (hasCrlf && hasBareLf);
  return { hasCrlf, isMixed };
}

function extractThemeInlineScript(html, relPath) {
  const matches = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)];
  const themeMatches = matches.filter((m) => m[1].includes('portfolio_theme_v1'));
  if (themeMatches.length !== 1) {
    fail('CSP inline script', `${relPath} expected 1 theme init <script>, found ${themeMatches.length}.`);
    return null;
  }
  return themeMatches[0][1];
}

function parseCspDirectives(cspHeader) {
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

function checkCspAndHeaders() {
  const headersText = readUtf8('_headers');
  const indexHtml = readUtf8('index.html');
  const notFoundHtml = readUtf8('404.html');
  if (!headersText || !indexHtml || !notFoundHtml) return;

  const cspLineMatch = headersText.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
  if (!cspLineMatch) {
    fail('CSP header', '_headers is missing root Content-Security-Policy directive.');
    return;
  }
  const rootCsp = cspLineMatch[1].trim();
  const directives = parseCspDirectives(rootCsp);
  const scriptSrc = directives.get('script-src') || [];
  const cspHashes = scriptSrc
    .map((tok) => tok.match(/^'sha256-([^']+)'$/)?.[1])
    .filter(Boolean);
  if (!cspHashes.length) {
    fail('CSP header', '_headers root CSP script-src does not declare a sha256 inline-script hash.');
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
      fail('CSP hardening', `_headers root CSP "${dirName}" must be strictly "${expectedToken}" (got "${tokens.join(' ')}").`);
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
    fail('Cloudflare Analytics CSP', '_headers script-src must include exact origin https://static.cloudflareinsights.com.');
  }
  if (!headersText.includes('/docs/Paulson_J_Resume.pdf') || !headersText.includes("object-src 'self'")) {
    fail('PDF CSP override', '_headers is missing /docs/Paulson_J_Resume.pdf object-src override.');
  }

  const extracted = [];
  for (const [relPath, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
    const scriptBody = extractThemeInlineScript(html, relPath);
    if (scriptBody === null) continue;

    const eol = inspectLineEndings(scriptBody);
    if (eol.isMixed) {
      fail('CSP EOL consistency', `${relPath} inline theme script contains mixed line endings.`);
      continue;
    }

    const rawHash = sha256Base64(scriptBody);
    const lfText = scriptBody.replace(/\r\n/g, '\n');
    const lfHash = sha256Base64(lfText);
    extracted.push({ relPath, lfText, eol, rawHash, lfHash });

    if (cspHashes.includes(rawHash) && !eol.hasCrlf) {
      pass(`CSP hash (${relPath})`, `sha256-${rawHash} matches _headers (LF)`);
    } else if (eol.hasCrlf && process.platform === 'win32' && !STRICT_EOL && cspHashes.includes(lfHash)) {
      warn(
        `CSP EOL (${relPath})`,
        `Working-tree CRLF checkout yields sha256-${rawHash}; LF normalized hash sha256-${lfHash} matches _headers.`,
      );
    } else {
      fail(
        `CSP hash mismatch (${relPath})`,
        `Exact script SHA-256 is sha256-${rawHash} (LF: sha256-${lfHash}), expected one of [${cspHashes.map((h) => `sha256-${h}`).join(', ')}].`,
      );
    }
  }

  if (extracted.length === 2 && extracted[0].lfText !== extracted[1].lfText) {
    fail('Theme script parity', 'Inline theme scripts in index.html and 404.html have diverged.');
  } else if (extracted.length === 2) {
    pass('Theme script parity', 'index.html and 404.html share identical theme script.');
  }
}

function isExternalOrIgnoredRef(ref) {
  return (
    !ref ||
    ref.startsWith('#') ||
    ref.startsWith('data:') ||
    ref.startsWith('mailto:') ||
    ref.startsWith('tel:') ||
    /^https?:\/\//i.test(ref)
  );
}

function checkLocalAssetPath(ref, baseDirRel, sourceFile) {
  const cleanRef = ref.trim().split('#')[0].split('?')[0];
  if (!cleanRef || isExternalOrIgnoredRef(cleanRef)) return true;

  const targetPath = cleanRef.startsWith('/')
    ? path.join(REPO_ROOT, cleanRef.slice(1))
    : path.resolve(REPO_ROOT, baseDirRel, cleanRef);

  if (!fs.existsSync(targetPath)) {
    fail('Missing asset', `${sourceFile} references missing path "${ref}" (resolved: ${path.relative(REPO_ROOT, targetPath)}).`);
    return false;
  }
  return true;
}

function checkAssetsAndGalleries() {
  const indexHtml = readUtf8('index.html');
  const notFoundHtml = readUtf8('404.html');
  const styleCss = readUtf8('css/style.css');
  if (!indexHtml || !notFoundHtml || !styleCss) return;

  let checkedCount = 0;

  for (const [relPath, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
    const attrMatches = html.matchAll(/\b(?:href|src|data-src)="([^"]+)"/gi);
    for (const m of attrMatches) {
      const val = m[1].trim();
      if (isExternalOrIgnoredRef(val)) continue;
      checkedCount += 1;
      checkLocalAssetPath(val, '.', relPath);
    }

    const srcsetMatches = html.matchAll(/\b(?:srcset|data-srcset)="([^"]+)"/gi);
    for (const m of srcsetMatches) {
      for (const candidate of m[1].split(',')) {
        const urlPart = candidate.trim().split(/\s+/)[0];
        if (!urlPart || isExternalOrIgnoredRef(urlPart)) continue;
        checkedCount += 1;
        checkLocalAssetPath(urlPart, '.', relPath);
      }
    }
  }

  const galleryMatches = [...indexHtml.matchAll(/data-gallery='([^']+)'/g)];
  if (galleryMatches.length < 6) {
    fail('Gallery metadata', `Expected at least 6 data-gallery payloads in index.html, found ${galleryMatches.length}.`);
  }
  for (const [idx, m] of galleryMatches.entries()) {
    let slides;
    try {
      slides = JSON.parse(m[1]);
    } catch (err) {
      fail('Gallery JSON', `Invalid JSON in gallery #${idx + 1}: ${err.message}`);
      continue;
    }
    if (!Array.isArray(slides) || slides.length === 0) {
      fail('Gallery JSON', `Gallery #${idx + 1} must be a non-empty array.`);
      continue;
    }
    for (const slide of slides) {
      if (!slide?.src) {
        fail('Gallery slide', `Gallery #${idx + 1} has a slide missing "src".`);
        continue;
      }
      checkedCount += 1;
      checkLocalAssetPath(slide.src, '.', `index.html (gallery #${idx + 1})`);
    }
  }

  const cssUrlMatches = styleCss.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi);
  for (const m of cssUrlMatches) {
    const ref = m[1].trim();
    if (isExternalOrIgnoredRef(ref)) continue;
    checkedCount += 1;
    checkLocalAssetPath(ref, 'css', 'css/style.css');
  }

  pass('Local assets & galleries', `${checkedCount} local asset references verified`);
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
    fail('Cache-busting', 'Missing ?v= query parameter on style.css or custom.js in index.html or 404.html.');
  } else if (idxCss !== errCss || idxJs !== errJs) {
    fail('Cache-busting parity', `Version mismatch between index.html (css=${idxCss}, js=${idxJs}) and 404.html (css=${errCss}, js=${errJs}).`);
  } else {
    pass('Cache-busting parity', `css?v=${idxCss}, js?v=${idxJs} matched across index.html and 404.html`);
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch (err) {
    fail('Resume manifest', `Invalid JSON in .github/resume-sync/manifest.json: ${err.message}`);
    return;
  }

  const ver = manifest?.sync?.shortVersion;
  if (!ver) {
    fail('Resume manifest', 'Missing sync.shortVersion in .github/resume-sync/manifest.json.');
    return;
  }

  const pdfRefs = [...indexHtml.matchAll(/href="docs\/Paulson_J_Resume\.pdf\?v=([^"]+)"/g)].map((m) => m[1]);
  const webpRefs = [...indexHtml.matchAll(/data-srcset="img\/resume-preview\.webp\?v=([^"]+)"/g)].map((m) => m[1]);
  const jpgRefs = [...indexHtml.matchAll(/data-src="img\/resume-preview\.jpg\?v=([^"]+)"/g)].map((m) => m[1]);

  if (pdfRefs.length !== 2 || webpRefs.length !== 1 || jpgRefs.length !== 1) {
    fail(
      'Resume-sync markup contract',
      `Expected 2 PDF, 1 WebP, and 1 JPG versioned refs in #resumeModal (got pdf=${pdfRefs.length}, webp=${webpRefs.length}, jpg=${jpgRefs.length}).`,
    );
  } else if ([...pdfRefs, ...webpRefs, ...jpgRefs].some((v) => v !== ver)) {
    fail('Resume-sync version mismatch', `Resume asset ?v= tags do not all match manifest shortVersion "${ver}".`);
  } else {
    pass('Resume-sync consistency', `All 4 #resumeModal references match manifest ${ver}`);
  }
}

function collectJsFiles(dirRel) {
  const fullDir = path.join(REPO_ROOT, dirRel);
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
    fail('JS syntax', 'No JS files found to check.');
    return;
  }
  for (const relPath of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', path.join(REPO_ROOT, relPath)], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      fail('JS syntax', `${relPath} failed syntax check: ${err.stderr?.toString() || err.message}`);
    }
  }
  pass('JS syntax', `${jsFiles.length} JS/MJS file(s) passed node --check`);
}

function checkJsonLdAndSitemap() {
  const indexHtml = readUtf8('index.html');
  const sitemapXml = readUtf8('sitemap.xml');
  if (indexHtml) {
    const ldMatches = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
    if (ldMatches.length !== 1) {
      fail('JSON-LD', `Expected 1 JSON-LD block in index.html, found ${ldMatches.length}.`);
    } else {
      try {
        const parsed = JSON.parse(ldMatches[0][1]);
        if (parsed['@type'] !== 'Person' || parsed.url !== 'https://paulsonj.me/') {
          fail('JSON-LD', 'JSON-LD must define @type "Person" with url "https://paulsonj.me/".');
        } else if ('telephone' in parsed) {
          fail('Privacy invariant', 'JSON-LD must not expose a public "telephone" property.');
        } else {
          pass('JSON-LD', 'Valid Person structured data anchored on https://paulsonj.me/');
        }
      } catch (err) {
        fail('JSON-LD', `JSON parse error: ${err.message}`);
      }
    }
  }

  if (sitemapXml) {
    const hasUrlset = /<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemapXml);
    const locMatch = sitemapXml.match(/<loc>([^<]+)<\/loc>/);
    const lastmodMatch = sitemapXml.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/);
    if (!hasUrlset || !locMatch || locMatch[1] !== 'https://paulsonj.me/' || !lastmodMatch) {
      fail('Sitemap', 'sitemap.xml must contain a valid urlset, canonical https://paulsonj.me/, and YYYY-MM-DD lastmod.');
    } else {
      pass('Sitemap', `Valid canonical entry (lastmod ${lastmodMatch[1]})`);
    }
  }
}

function checkPrivacyAndHygiene() {
  const indexHtml = readUtf8('index.html');
  const notFoundHtml = readUtf8('404.html');
  const assetsIgnore = readUtf8('.assetsignore');
  if (!indexHtml || !notFoundHtml || !assetsIgnore) return;

  // Check privacy: no tel: links or direct personal phone sequence in static HTML.
  for (const [relPath, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
    if (/\bhref\s*=\s*["']tel:/i.test(html) || /93609\s*58479/.test(html)) {
      fail('Privacy invariant', `${relPath} exposes a raw phone number or tel: link in static HTML.`);
    }
  }
  pass('Privacy invariant', 'No static phone numbers or tel: links in public HTML/JSON-LD');

  // Check duplicate IDs in index.html.
  const ids = [...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  const dupes = new Set();
  for (const id of ids) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  if (dupes.size) {
    fail('Duplicate IDs', `index.html has duplicate element IDs: ${[...dupes].join(', ')}`);
  } else {
    pass('DOM IDs', `${ids.length} unique element IDs in index.html`);
  }

  // Check #cert-lb-verify has no stale placeholder href when hidden initially.
  const certVerifyTag = indexHtml.match(/<a[^>]*id="cert-lb-verify"[^>]*>/i)?.[0] || '';
  if (/\bhref=/i.test(certVerifyTag)) {
    fail('Lightbox verify link', '#cert-lb-verify should not declare a hardcoded placeholder href in initial HTML.');
  } else {
    pass('Lightbox verify link', '#cert-lb-verify initializes cleanly without a placeholder href');
  }

  // Check SVG symbols: 0 missing, 0 unused.
  const customJs = readUtf8('js/custom.js') || '';
  const definedSymbols = [...indexHtml.matchAll(/<symbol\s+id="([^"]+)"/g)].map((m) => m[1]);
  const usedSymbols = new Set([
    ...[...indexHtml.matchAll(/<use\s+href="#([^"]+)"/g)].map((m) => m[1]),
    ...[...notFoundHtml.matchAll(/<use\s+href="#([^"]+)"/g)].map((m) => m[1]),
    ...[...customJs.matchAll(/#icon-[a-z0-9-]+/gi)].map((m) => m[0].slice(1)),
  ]);
  const missingSymbols = [...usedSymbols].filter((id) => !definedSymbols.includes(id));
  const unusedSymbols = definedSymbols.filter((id) => !usedSymbols.has(id));
  if (missingSymbols.length) {
    fail('SVG symbols', `Missing <symbol> definitions: ${missingSymbols.join(', ')}`);
  } else if (unusedSymbols.length) {
    fail('SVG symbols', `Unused <symbol> definitions in index.html: ${unusedSymbols.join(', ')}`);
  } else {
    pass('SVG symbols', `${definedSymbols.length} symbols defined, 0 missing, 0 unused`);
  }

  // Ensure scripts/ and package.json remain excluded from Cloudflare static assets.
  const ignoreLines = assetsIgnore.split(/\r?\n/).map((l) => l.trim());
  for (const requiredIgnore of ['scripts/', 'package.json']) {
    if (!ignoreLines.includes(requiredIgnore)) {
      fail('Assetsignore', `.assetsignore must include "${requiredIgnore}" to keep CI/tooling private.`);
    }
  }
  pass('Assetsignore', 'scripts/ and package.json excluded from public Cloudflare assets');
}

function main() {
  checkCspAndHeaders();
  checkAssetsAndGalleries();
  checkCacheBustingAndResumeSync();
  checkJsSyntax();
  checkJsonLdAndSitemap();
  checkPrivacyAndHygiene();

  for (const msg of passes) console.log(`PASS  ${msg}`);
  for (const msg of warnings) console.warn(`WARN  ${msg}`);
  for (const msg of failures) console.error(`FAIL  ${msg}`);

  console.log(`\nSummary: ${passes.length} passed, ${warnings.length} warning(s), ${failures.length} failed.`);
  process.exit(failures.length > 0 ? 1 : 0);
}

main();
