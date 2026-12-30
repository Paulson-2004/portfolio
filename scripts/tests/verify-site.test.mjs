import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  containsProtectedPhonePattern,
  extractCssUrls,
  extractDataGalleryPayloads,
  extractRootCspFromHeaders,
  runSiteVerification,
  stripCssComments,
  validateProjectMatrixConsistency,
  validateSitemapXml,
} from '../verify-site.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REAL_REPO_ROOT = path.resolve(THIS_DIR, '..', '..');

function makeReporter() {
  const passes = [];
  const warnings = [];
  const failures = [];
  return {
    passes,
    warnings,
    failures,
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
}

function buildMinimalValidSite(tempRoot, { useDoubleQuotedGallery = false } = {}) {
  const inlineScript = "\n    (function () { var k = 'portfolio_theme_v1'; }());\n  ";
  const hash = crypto.createHash('sha256').update(inlineScript, 'utf8').digest('base64');

  fs.mkdirSync(path.join(tempRoot, 'css'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, 'js'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, 'img'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, '.github', 'resume-sync'), { recursive: true });

  fs.writeFileSync(path.join(tempRoot, 'img', 'shot.webp'), 'webp-bytes');
  fs.writeFileSync(path.join(tempRoot, 'img', 'resume-preview.webp'), 'webp-bytes');
  fs.writeFileSync(path.join(tempRoot, 'img', 'resume-preview.jpg'), 'jpg-bytes');
  fs.writeFileSync(path.join(tempRoot, 'docs', 'Paulson_J_Resume.pdf'), '%PDF-1.4');
  fs.writeFileSync(path.join(tempRoot, 'package.json'), '{"name":"tmp"}\n');
  fs.writeFileSync(path.join(tempRoot, '.assetsignore'), 'scripts/\npackage.json\n.gitignore\n.figma/\n*.md\n');
  fs.writeFileSync(
    path.join(tempRoot, 'wrangler.jsonc'),
    '{\n  "name": "tmp",\n  "workers_dev": false,\n  "preview_urls": false,\n  "assets": { "directory": "." }\n}\n',
  );
  fs.writeFileSync(path.join(tempRoot, 'css', 'style.css'), '/* url("img/missing-commented.webp") */\nbody { background: url("../img/shot.webp"); }\n');
  fs.writeFileSync(path.join(tempRoot, 'js', 'custom.js'), 'console.log("ok");\n');
  fs.writeFileSync(path.join(tempRoot, 'scripts', 'helper.mjs'), 'export const x = 1;\n');
  fs.writeFileSync(
    path.join(tempRoot, '.github', 'resume-sync', 'manifest.json'),
    JSON.stringify({
      source: { updatedAt: '2026-12-07T13:30:00.000Z' },
      sync: { shortVersion: '20261207-abc123' },
    }),
  );
  fs.writeFileSync(
    path.join(tempRoot, 'sitemap.xml'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://paulsonj.me/</loc><lastmod>2026-12-07</lastmod></url>\n</urlset>\n',
  );

  // Place /docs/* BEFORE /* to verify rule-order independence.
  const headers = [
    '/docs/*',
    '  ! Content-Security-Policy',
    "  Content-Security-Policy: default-src 'none'; object-src 'none'",
    '',
    '/docs/Paulson_J_Resume.pdf',
    '  ! Content-Security-Policy',
    "  Content-Security-Policy: default-src 'none'; object-src 'self'",
    '',
    '/*',
    `  Content-Security-Policy: default-src 'none'; script-src 'self' 'sha256-${hash}' https://static.cloudflareinsights.com; connect-src 'self'; object-src 'none'; frame-ancestors 'none'`,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(tempRoot, '_headers'), headers, 'utf8');

  const galleryJson = '[{"src":"img/shot.webp"}]';
  const galleryAttr = useDoubleQuotedGallery
    ? `data-gallery="${galleryJson.replace(/"/g, '&quot;')}"`
    : `data-gallery='${galleryJson}'`;

  const indexHtml = [
    '<!doctype html><html><head>',
    `<script>${inlineScript}</script>`,
    '<link href="css/style.css?v=1" rel="stylesheet">',
    '<script type="application/ld+json">{"@type":"Person","url":"https://paulsonj.me/"}</script>',
    '</head><body>',
    '<svg><symbol id="icon-ok"></symbol></svg>',
    '<svg><use href="#icon-ok"/></svg>',
    `<figure class="dialog-gallery" ${galleryAttr}></figure>`,
    '<a id="cert-lb-verify" hidden>Verify</a>',
    '<div id="resumeModal">',
    '  <p>Resume updated: <time id="resume-sync-date" datetime="2026-12-07">December 7, 2026</time></p>',
    '  <a href="docs/Paulson_J_Resume.pdf?v=20261207-abc123">Download</a>',
    '  <a href="docs/Paulson_J_Resume.pdf?v=20261207-abc123">Open</a>',
    '  <source data-srcset="img/resume-preview.webp?v=20261207-abc123">',
    '  <img id="resume-preview-img" data-src="img/resume-preview.jpg?v=20261207-abc123">',
    '</div>',
    '<script src="js/custom.js?v=1" defer></script>',
    '</body></html>',
  ].join('\n');

  const notFoundHtml = [
    '<!doctype html><html><head>',
    `<script>${inlineScript}</script>`,
    '<link href="/css/style.css?v=1" rel="stylesheet">',
    '</head><body>',
    '<svg><use href="#icon-ok"/></svg>',
    '<script src="/js/custom.js?v=1" defer></script>',
    '</body></html>',
  ].join('\n');

  fs.writeFileSync(path.join(tempRoot, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(tempRoot, '404.html'), notFoundHtml, 'utf8');
}

test('extractRootCspFromHeaders scopes strictly to /* regardless of rule order', () => {
  const orderedReordered = [
    '/docs/*',
    "  Content-Security-Policy: default-src 'none'; object-src 'self'",
    '',
    '/*',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'sha256-ROOT=' https://static.cloudflareinsights.com",
  ].join('\n');
  const rep1 = makeReporter();
  const res1 = extractRootCspFromHeaders(orderedReordered, rep1);
  assert.equal(rep1.failures.length, 0);
  assert.ok(res1.rootCsp.includes("'sha256-ROOT='"));

  const missingRoot = "/docs/*\n  Content-Security-Policy: default-src 'none'\n";
  const rep2 = makeReporter();
  assert.equal(extractRootCspFromHeaders(missingRoot, rep2), null);
  assert.match(rep2.failures[0], /missing the root "\/\*"/);

  const missingRootCsp = '/*\n  X-Frame-Options: DENY\n';
  const rep3 = makeReporter();
  assert.equal(extractRootCspFromHeaders(missingRootCsp, rep3), null);
  assert.match(rep3.failures[0], /missing a Content-Security-Policy/);

  const dupRootCsp = "/*\n  Content-Security-Policy: default-src 'none'\n  Content-Security-Policy: default-src 'self'\n";
  const rep4 = makeReporter();
  assert.equal(extractRootCspFromHeaders(dupRootCsp, rep4), null);
  assert.match(rep4.failures[0], /2 Content-Security-Policy/);

  const dupRootBlock = "/*\n  Content-Security-Policy: default-src 'none'\n\n/*\n  Content-Security-Policy: default-src 'none'\n";
  const rep5 = makeReporter();
  assert.equal(extractRootCspFromHeaders(dupRootBlock, rep5), null);
  assert.match(rep5.failures[0], /duplicate root "\/\*"/);
});

test('stripCssComments and extractCssUrls ignore comments while preserving quoted comment-like URLs', () => {
  const css = [
    "/* commented: background: url('/img/ghost.webp'); */",
    "a { background: url('/img/example.webp'); }",
    'b { background: url("https://example.com/*not-a-comment*/img.png"); }',
    "c { background: url('data:image/svg+xml,<svg></svg>'); }",
    'd { background: url(../fonts/inter.woff2); }',
  ].join('\n');

  const stripped = stripCssComments(css);
  assert.equal(stripped.includes('ghost.webp'), false);
  assert.deepEqual(extractCssUrls(css), [
    '/img/example.webp',
    'https://example.com/*not-a-comment*/img.png',
    'data:image/svg+xml,<svg></svg>',
    '../fonts/inter.woff2',
  ]);
});

test('extractDataGalleryPayloads handles single quotes, double quotes, whitespace, and absence', () => {
  const html = [
    '<div data-note="ignored" data-gallery=\'[{"src":"img/a.webp"}]\'></div>',
    '<figure class="dialog-gallery" data-other="x" data-gallery = "[{&quot;src&quot;:&quot;img/b.webp&quot;}]"></figure>',
    '<p>data-gallery=\'[{"src":"not-an-attr"}]\'</p>',
  ].join('\n');

  const payloads = extractDataGalleryPayloads(html);
  assert.equal(payloads.length, 2);
  assert.deepEqual(JSON.parse(payloads[0]), [{ src: 'img/a.webp' }]);
  assert.deepEqual(JSON.parse(payloads[1]), [{ src: 'img/b.webp' }]);

  assert.deepEqual(extractDataGalleryPayloads('<div><p>No gallery</p></div>'), []);
});

test('validateSitemapXml validates all <loc> entries and rejects malformed or foreign origins', () => {
  const single = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://paulsonj.me/</loc><lastmod>2026-12-07</lastmod></url></urlset>';
  const rep1 = makeReporter();
  assert.deepEqual(validateSitemapXml(single, rep1), ['https://paulsonj.me/']);
  assert.equal(rep1.failures.length, 0);

  const multiFuture = [
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url><loc>https://paulsonj.me/</loc><lastmod>2026-12-07</lastmod></url>',
    '  <url><loc>https://paulsonj.me/projects/chapterwhen/</loc><lastmod>2026-12-07</lastmod></url>',
    '</urlset>',
  ].join('\n');
  const rep2 = makeReporter();
  assert.deepEqual(validateSitemapXml(multiFuture, rep2), [
    'https://paulsonj.me/',
    'https://paulsonj.me/projects/chapterwhen/',
  ]);
  assert.equal(rep2.failures.length, 0);

  const foreignOrigin = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://paulsonj.me/</loc><lastmod>2026-12-07</lastmod></url><url><loc>https://evil.example/phish</loc><lastmod>2026-12-07</lastmod></url></urlset>';
  const rep3 = makeReporter();
  validateSitemapXml(foreignOrigin, rep3);
  assert.match(rep3.failures[0], /canonical origin https:\/\/paulsonj\.me/);

  const malformedUrl = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>not a valid url</loc><lastmod>2026-12-07</lastmod></url></urlset>';
  const rep4 = makeReporter();
  validateSitemapXml(malformedUrl, rep4);
  assert.match(rep4.failures[0], /malformed/);

  const emptySitemap = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
  const rep5 = makeReporter();
  validateSitemapXml(emptySitemap, rep5);
  assert.match(rep5.failures[0], /at least one <loc>/);
});

test('containsProtectedPhonePattern catches all formatted variants without flagging unrelated numbers', () => {
  const firstHalf = String.fromCharCode(57, 51, 54, 48, 57);
  const secondHalf = String.fromCharCode(53, 56, 52, 55, 57);

  for (const sep of [' ', '', '-', '.']) {
    const sample = `Contact: ${firstHalf}${sep}${secondHalf}`;
    assert.equal(containsProtectedPhonePattern(sample, { isHtml: true }), true, `Expected match for separator "${sep}"`);
    assert.equal(containsProtectedPhonePattern(`const s = "${sample}";`, { isHtml: false }), true);
  }
  assert.equal(containsProtectedPhonePattern(`+91 ${firstHalf} ${secondHalf}`, { isHtml: true }), true);
  assert.equal(containsProtectedPhonePattern('href="tel:+15550100"', { isHtml: true }), true);

  // Legitimate dynamic builder in js/custom.js and unrelated numeric content must pass.
  assert.equal(containsProtectedPhonePattern('link.href = `tel:${groups.join("")}`;', { isHtml: false }), false);
  assert.equal(containsProtectedPhonePattern('id="20261207" width="1440" data-id="93609058479"', { isHtml: true }), false);
});

test('runSiteVerification integration checks reordered _headers, double-quoted gallery, invalid gallery, and sanitized privacy failures', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-site-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  buildMinimalValidSite(tmp, { useDoubleQuotedGallery: true });
  const okRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(okRes.ok, true, `Unexpected failures: ${okRes.failures.join('; ')}`);

  // Inject invalid gallery JSON and verify failure.
  const idxPath = path.join(tmp, 'index.html');
  const origHtml = fs.readFileSync(idxPath, 'utf8');
  fs.writeFileSync(idxPath, origHtml.replace('[{&quot;src&quot;:&quot;img/shot.webp&quot;}]', '{bad-json'));
  const badGalleryRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(badGalleryRes.ok, false);
  assert.ok(badGalleryRes.failures.some((f) => f.includes('Gallery JSON')));

  // Restore valid HTML, inject hyphenated phone into js/custom.js, verify sanitized failure message.
  fs.writeFileSync(idxPath, origHtml);
  const firstHalf = String.fromCharCode(57, 51, 54, 48, 57);
  const secondHalf = String.fromCharCode(53, 56, 52, 55, 57);
  const jsPath = path.join(tmp, 'js', 'custom.js');
  fs.writeFileSync(jsPath, `const phone = "${firstHalf}-${secondHalf}";\n`);
  const privacyRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(privacyRes.ok, false);
  const privacyFail = privacyRes.failures.find((f) => f.includes('Privacy invariant failed'));
  assert.ok(privacyFail, 'Expected Privacy invariant failed message');
  assert.equal(privacyFail.includes(firstHalf), false, 'Failure message must never echo phone digits');
  assert.equal(privacyFail.includes(secondHalf), false, 'Failure message must never echo phone digits');

  // Deployment hardening: dev-tooling metadata and secondary hostnames must stay excluded/disabled.
  fs.writeFileSync(jsPath, 'console.log("ok");\n');
  const ignorePath = path.join(tmp, '.assetsignore');
  fs.writeFileSync(ignorePath, 'scripts/\npackage.json\n.figma/\n');
  const noGitignoreRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(noGitignoreRes.ok, false);
  assert.ok(noGitignoreRes.failures.some((f) => f.includes('Assetsignore') && f.includes('".gitignore"')));
  fs.writeFileSync(ignorePath, 'scripts/\npackage.json\n.gitignore\n');
  const noFigmaRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.ok(noFigmaRes.failures.some((f) => f.includes('Assetsignore') && f.includes('".figma/"')));
  fs.writeFileSync(ignorePath, 'scripts/\npackage.json\n.gitignore\n.figma/\n');
  const noMarkdownRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.ok(noMarkdownRes.failures.some((f) => f.includes('Assetsignore') && f.includes('"*.md"')));
  fs.writeFileSync(ignorePath, 'scripts/\npackage.json\n.gitignore\n.figma/\n*.md\n');

  const wranglerPath = path.join(tmp, 'wrangler.jsonc');
  fs.writeFileSync(wranglerPath, '{ "name": "tmp", "assets": { "directory": "." } }\n');
  const hostRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(hostRes.ok, false);
  assert.ok(hostRes.failures.some((f) => f.includes('Worker hostnames') && f.includes('"workers_dev": false') && f.includes('"preview_urls": false')));
  fs.writeFileSync(wranglerPath, '{\n  // workers.dev stays off\n  "workers_dev": false,\n  "preview_urls": false\n}\n');
  const hostOkRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(hostOkRes.ok, true, `Unexpected failures: ${hostOkRes.failures.join('; ')}`);

  // Verify resume freshness mismatches and duplicate #resume-sync-date fail cleanly.
  fs.writeFileSync(jsPath, 'console.log("ok");\n');
  fs.writeFileSync(idxPath, origHtml.replace('December 7, 2026', 'December 1, 2026'));
  const staleDateRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(staleDateRes.ok, false);
  assert.ok(staleDateRes.failures.some((f) => f.includes('Resume freshness mismatch')));

  fs.writeFileSync(
    idxPath,
    origHtml.replace(
      '<time id="resume-sync-date" datetime="2026-12-07">December 7, 2026</time>',
      '<time id="resume-sync-date" datetime="2026-12-07">December 7, 2026</time><time id="resume-sync-date" datetime="2026-12-07">December 7, 2026</time>',
    ),
  );
  const dupDateRes = runSiteVerification({ repoRoot: tmp, strictEol: true, platform: 'linux', minGalleries: 1, expectedProjects: 0 });
  assert.equal(dupDateRes.ok, false);
  assert.ok(dupDateRes.failures.some((f) => f.includes('Resume freshness markup')));
});

test('git diff --check catches committed trailing whitespace and conflict markers in PR range', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'git-diff-check-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

  const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git(['init']);
  git(['config', 'user.name', 'Test User']);
  git(['config', 'user.email', 'test@example.com']);

  fs.writeFileSync(path.join(repo, 'file.txt'), 'clean line\n');
  git(['add', 'file.txt']);
  git(['commit', '-m', 'base commit']);
  const baseSha = git(['rev-parse', 'HEAD']).trim();

  // Clean commit passes git diff --check <base>...HEAD.
  git(['checkout', '-b', 'feature']);
  fs.writeFileSync(path.join(repo, 'file.txt'), 'clean line\nsecond clean line\n');
  git(['add', 'file.txt']);
  git(['commit', '-m', 'clean feature commit']);
  const cleanRun = spawnSync('git', ['diff', '--check', `${baseSha}...HEAD`], { cwd: repo, encoding: 'utf8' });
  assert.equal(cleanRun.status, 0);

  // Committed trailing whitespace fails git diff --check <base>...HEAD.
  fs.writeFileSync(path.join(repo, 'file.txt'), 'clean line\ntrailing space   \n');
  git(['add', 'file.txt']);
  git(['commit', '-m', 'trailing whitespace commit']);
  const wsRun = spawnSync('git', ['diff', '--check', `${baseSha}...HEAD`], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(wsRun.status, 0);
  assert.match(wsRun.stdout + wsRun.stderr, /trailing whitespace/i);

  // Committed conflict markers also fail git diff --check <base>...HEAD.
  fs.writeFileSync(path.join(repo, 'file.txt'), '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> branch\n');
  git(['add', 'file.txt']);
  git(['commit', '-m', 'conflict marker commit']);
  const conflictRun = spawnSync('git', ['diff', '--check', `${baseSha}...HEAD`], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(conflictRun.status, 0);
  assert.match(conflictRun.stdout + conflictRun.stderr, /conflict marker/i);
});

test('validateProjectMatrixConsistency enforces parity and rejects mismatches, orphans, order drift, and missing dialogs', () => {
  const validHtml = [
    '<div id="project-grid">',
    '  <article class="project-card" data-project-id="alpha" data-category="fullstack backend" data-skills="react nodejs">',
    '    <button data-dialog-open="modal-alpha">Case study</button>',
    '  </article>',
    '  <article class="project-card" data-project-id="beta" data-category="backend" data-skills="python sqlserver">',
    '    <button data-dialog-open="modal-beta">Case study</button>',
    '  </article>',
    '</div>',
    '<div id="project-matrix-wrap"><table><tbody>',
    '  <tr data-project-id="alpha" data-category="backend fullstack" data-skills="nodejs react"><td><button data-dialog-open="modal-alpha">Case study</button></td></tr>',
    '  <tr data-project-id="beta" data-category="backend" data-skills="sqlserver python"><td><button data-dialog-open="modal-beta">Case study</button></td></tr>',
    '</tbody></table></div>',
    '<dialog id="modal-alpha"></dialog><dialog id="modal-beta"></dialog>',
  ].join('\n');

  const okRep = makeReporter();
  validateProjectMatrixConsistency(validHtml, okRep, { expectedProjects: 2 });
  assert.equal(okRep.failures.length, 0);

  const missingRowRep = makeReporter();
  validateProjectMatrixConsistency(validHtml.replace(/<tr data-project-id="beta"[\s\S]*?<\/tr>/, ''), missingRowRep, { expectedProjects: 2 });
  assert.ok(missingRowRep.failures.some((f) => f.includes('Project matrix')));

  const orphanRowRep = makeReporter();
  validateProjectMatrixConsistency(
    validHtml.replace('</tbody>', '  <tr data-project-id="gamma" data-category="ai" data-skills="python"><td><button data-dialog-open="modal-alpha"></button></td></tr></tbody>'),
    orphanRowRep,
    { expectedProjects: 2 },
  );
  assert.ok(orphanRowRep.failures.some((f) => f.includes('Orphaned Matrix row "gamma"')));

  const orderRep = makeReporter();
  validateProjectMatrixConsistency(
    validHtml.replace('data-project-id="alpha"', 'data-project-id="temp"').replace('data-project-id="beta"', 'data-project-id="alpha"').replace('data-project-id="temp"', 'data-project-id="beta"'),
    orderRep,
    { expectedProjects: 2 },
  );
  assert.ok(orderRep.failures.some((f) => f.includes('order mismatch')));

  const skillRep = makeReporter();
  validateProjectMatrixConsistency(validHtml.replace('data-skills="nodejs react"', 'data-skills="nodejs"'), skillRep, { expectedProjects: 2 });
  assert.ok(skillRep.failures.some((f) => f.includes('Skill mismatch')));

  const dialogRep = makeReporter();
  validateProjectMatrixConsistency(validHtml.replace('<dialog id="modal-beta"></dialog>', ''), dialogRep, { expectedProjects: 2 });
  assert.ok(dialogRep.failures.some((f) => f.includes('missing dialog "#modal-beta"')));
});

test('real portfolio repository passes runSiteVerification cleanly', () => {
  const res = runSiteVerification({ repoRoot: REAL_REPO_ROOT });
  assert.equal(res.ok, true, `Unexpected failures: ${res.failures.join('; ')}`);
});

test('every résumé dialog trigger is a native PDF link that works with or without JavaScript', () => {
  const indexHtml = fs.readFileSync(path.join(REAL_REPO_ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(REAL_REPO_ROOT, 'css', 'style.css'), 'utf8');

  const triggers = [...indexHtml.matchAll(/<(\w+)\b([^>]*\bdata-dialog-open="resumeModal"[^>]*)>/g)];
  assert.ok(triggers.length >= 3, 'expected the nav, hero and contact résumé triggers');
  for (const [, tag, attrs] of triggers) {
    assert.equal(tag, 'a', 'résumé triggers must be <a> elements so they still open the PDF if custom.js fails');
    // Unversioned root-relative href: always fresh (max-age=0 on the PDF) and deliberately outside the
    // résumé-sync contract, which rewrites exactly two versioned docs/Paulson_J_Resume.pdf?v= links.
    assert.match(attrs, /\bhref="\/docs\/Paulson_J_Resume\.pdf"/, 'résumé trigger must link to /docs/Paulson_J_Resume.pdf');
  }

  // No stylesheet rule may hide résumé triggers when the .js class is missing (script failed or was slow).
  assert.doesNotMatch(css, /:not\(\.js\)[^{]*data-dialog-open="resumeModal"/);

  // The <noscript> download link stays as the explicit no-JS download path (also pinned by the résumé-sync suite).
  assert.match(
    indexHtml,
    /<noscript><a [^>]*href="\/docs\/Paulson_J_Resume\.pdf"[^>]*download="Paulson_J_Resume\.pdf"[^>]*>[^<]+<\/a><\/noscript>/,
  );
});

test('_headers Permissions-Policy keeps sensors restricted and drops the retired interest-cohort token', () => {
  const headers = fs.readFileSync(path.join(REAL_REPO_ROOT, '_headers'), 'utf8');
  const policy = headers.match(/^\s*Permissions-Policy:\s*(.+)$/m)?.[1] ?? '';
  for (const feature of ['camera=()', 'microphone=()', 'geolocation=()']) {
    assert.ok(policy.includes(feature), `Permissions-Policy must keep ${feature}`);
  }
  assert.equal(policy.includes('interest-cohort'), false);
  assert.equal(/workers\.dev/.test(headers), false, '_headers must not carry rules for the retired workers.dev hostname');
});
