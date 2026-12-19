import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

async function readUiFile(relPath) {
  return readFile(resolve(ROOT, relPath), 'utf8');
}

function extractMediaBlock(css, querySubstring) {
  const idx = css.indexOf(querySubstring);
  assert.notEqual(idx, -1, `Expected media query containing "${querySubstring}"`);
  const braceStart = css.indexOf('{', idx);
  assert.notEqual(braceStart, -1, 'Expected opening brace for media query');
  let depth = 0;
  for (let i = braceStart; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(braceStart + 1, i);
      }
    }
  }
  throw new Error(`Unclosed media block for "${querySubstring}"`);
}

function extractCssRuleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'm');
  const match = css.match(re);
  assert.ok(match, `Expected CSS rule for "${selector}"`);
  return match[1];
}

test('sidepanel.css: .hidden utility and tab-mode reader-column do not conflict', async () => {
  const css = await readUiFile('src/ui/sidepanel.css');

  const hiddenBody = extractCssRuleBody(css, '.hidden');
  assert.match(hiddenBody, /display:\s*none\s*!important\s*;/);

  const media1024 = extractMediaBlock(css, '@media (min-width: 1024px)');
  const readerColBody = extractCssRuleBody(media1024, 'body.tab-mode .reader-column');
  assert.doesNotMatch(
    readerColBody,
    /display\s*:[^;]*!important/i,
    'body.tab-mode .reader-column must not override .hidden with display: ... !important'
  );
  assert.match(readerColBody, /grid-row:\s*1\s*;/);
});

test('sidepanel.css: all tab-mode grid columns declare grid-row: 1 and support collapsed 2-col layout', async () => {
  const css = await readUiFile('src/ui/sidepanel.css');
  const media1024 = extractMediaBlock(css, '@media (min-width: 1024px)');

  for (const selector of [
    'body.tab-mode .nav-rail',
    'body.tab-mode .feed-column',
    'body.tab-mode .reader-column',
    'body.tab-mode .settings-view',
  ]) {
    const body = extractCssRuleBody(media1024, selector);
    assert.match(body, /grid-row:\s*1\s*;/, `${selector} must declare grid-row: 1`);
  }

  const collapsedShell = extractCssRuleBody(media1024, 'body.tab-mode.reader-collapsed .app-shell');
  assert.match(collapsedShell, /grid-template-columns:\s*248px\s+minmax\(0,\s*1fr\)\s*;/);

  const activeIconBtn = extractCssRuleBody(css, '.icon-btn.is-active');
  assert.match(activeIconBtn, /background:/);
});

test('sidepanel.html: MV3 CSP compliance (no inline script or on*= attributes) and all init() IDs exist', async () => {
  const html = await readUiFile('src/ui/sidepanel.html');
  const js = await readUiFile('src/ui/sidepanel.js');

  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'Inline <script> is forbidden in MV3');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'Inline on*= handlers are forbidden in MV3');

  const idsMatch = js.match(/async function init\(\)\s*\{\s*const ids\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(idsMatch, 'Expected const ids = [...] inside init()');
  const ids = Array.from(idsMatch[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
  assert.ok(ids.length > 30, 'Expected full DOM id list in init()');

  for (const id of ids) {
    assert.ok(
      html.includes(`id="${id}"`),
      `Expected id="${id}" in sidepanel.html`
    );
  }
});

test('sidepanel.js: wires syncDesktopLayout, closeReaderPane, Esc close, and auto-exit from Settings', async () => {
  const js = await readUiFile('src/ui/sidepanel.js');

  assert.match(js, /function syncDesktopLayout\(/);
  assert.match(js, /function closeReaderPane\(/);
  assert.match(js, /reader-close-btn/);
  assert.match(js, /aria-label', '关闭阅读栏'/);
  assert.match(js, /if \(isDesktopThreeCol\(\) && !state\.readerCollapsed\)\s*\{\s*closeReaderPane\(\);\s*return;\s*\}/);
  assert.match(js, /if \(isSettingsOpen\(\)\) setSettingsVisible\(false\);/);
});

test('sidepanel V5: zero colored emoji, journal TOC, 3-tab reader, lightbox, and no blackbox numeric score', async () => {
  const html = await readUiFile('src/ui/sidepanel.html');
  const js = await readUiFile('src/ui/sidepanel.js');
  const css = await readUiFile('src/ui/sidepanel.css');

  for (const emoji of ['🦾', '🤏', '🦿', '🔁', '📚', '⭐', '💬', '👀']) {
    assert.ok(!html.includes(emoji), `Unexpected emoji ${emoji} in sidepanel.html`);
    assert.ok(!js.includes(emoji), `Unexpected emoji ${emoji} in sidepanel.js`);
  }

  assert.match(html, /id="openWorkbenchBannerBtn"/);
  assert.match(html, /id="journalNavList"/);
  assert.match(html, /id="imageLightbox"/);
  assert.match(js, /id = 'readerTabBar'|tabBar\.id = 'readerTabBar'/);
  assert.match(js, /extractPaperSignals\(/);
  assert.match(js, /segmentAbstractSentences\(/);
  assert.match(js, /getTimeBucket\(/);
  assert.match(js, /isLlmConfigured\(/);
  assert.doesNotMatch(js, /\$\{paper\.score \?\? 0\}分/);
  assert.match(css, /\.pdf-preview-frame/);
  assert.match(css, /\.card-snippet/);
});
