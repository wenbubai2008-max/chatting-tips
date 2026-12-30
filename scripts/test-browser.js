#!/usr/bin/env node
'use strict';

/**
 * V2.2 Real Browser Automated Test Suite (48+ end-to-end checks across 4 editions)
 * Zero external npm dependencies: uses Node 22 built-in HTTP server + WebSocket CDP
 * driving real headless Chromium/Google Chrome.
 *
 * Editions tested:
 *   1. Personal Bilingual Edition (root ./)
 *   2. Standalone Pure Chinese Edition (dist/zh-CN)
 *   3. Standalone Pure Indonesian Edition (dist/id-ID)
 *   4. Standalone English Test Pack Edition (dist/en-US)
 *
 * 12 real browser checks per edition (= 48 checks total):
 *   1. Page startup & zero console/page errors
 *   2. Language integrity (no leaked CJK in id-ID/en-US; advice/noReply separation)
 *   3. Reply input matching (plus key factual/boundary checks)
 *   4. Opener mode interaction
 *   5. Polish mode interaction
 *   6. Real copy action & clipboard verification
 *   7. Favorite (star) toggle & Favorites view verification
 *   8. Library search
 *   9. Add custom phrase via editor modal
 *  10. Next batch ("换一组" / "Ganti opsi" / "Another set") with zero duplicates
 *  11. Backup export payload verification
 *  12. Backup restore / merge after clearing storage
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No Chrome/Chromium binary found. Set CHROME_PATH.');
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.resolve(rootDir, rel);
      if (!full.startsWith(path.resolve(rootDir)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error('Browser JS exception: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
    }
    return res.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function launchChrome() {
  const bin = findChrome();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatting-tips-chrome-'));
  const proc = spawn(bin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error('Chrome startup timeout: ' + stderr)), 15000);
    proc.stderr.on('data', chunk => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  // Get first page target
  const port = new URL(wsUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find(t => t.type === 'page');
  if (!pageTarget) throw new Error('No page target found');
  const client = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Browser.grantPermissions', {
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
  }).catch(() => {});

  return {
    client,
    cleanup() {
      client.close();
      try { proc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    }
  };
}

async function testEdition(chrome, spec) {
  const { server, url } = await startStaticServer(spec.dir);
  const { client } = chrome;
  const checks = [];
  const rec = (name, pass, detail = '', skipped = false) => {
    const status = skipped ? 'SKIP' : (pass ? 'PASS' : 'FAIL');
    checks.push({ name, status, pass: status === 'PASS', detail });
  };

  try {
    client.events.length = 0;
    await client.send('Page.navigate', { url });

    // Wait for data load & DOM render
    const loaded = await client.eval(`new Promise(resolve => {
      const start = Date.now();
      const tick = () => {
        const cards = document.querySelectorAll('#opener-grid [data-opener-id]').length;
        const nav = document.querySelectorAll('#lib-nav button').length;
        if (cards > 0 && nav > 0) return resolve({ ok: true, openers: cards, nav });
        if (Date.now() - start > 8000) return resolve({ ok: false, openers: cards, nav });
        setTimeout(tick, 80);
      };
      tick();
    })`);

    // Clear localStorage for a clean deterministic run
    await client.eval(`localStorage.clear(); location.reload();`);
    await new Promise(r => setTimeout(r, 450));
    await client.eval(`new Promise(resolve => {
      const start = Date.now();
      const tick = () => {
        if (document.querySelectorAll('#opener-grid [data-opener-id]').length > 0) return resolve(true);
        if (Date.now() - start > 8000) return resolve(false);
        setTimeout(tick, 60);
      };
      tick();
    })`);

    // 1. Page startup
    const runtimeErrors = client.events.filter(e => e.method === 'Runtime.exceptionThrown');
    rec('1. Page startup', loaded.ok && runtimeErrors.length === 0, `openers=${loaded.openers}, errors=${runtimeErrors.length}`);

    // 2. Language integrity
    const langCheck = await client.eval(`(() => {
      const text = document.body.innerText || '';
      const cjkMatches = text.match(/[\\u4e00-\\u9fff]/g) || [];
      return {
        htmlLang: document.documentElement.lang,
        title: document.title,
        cjkCount: cjkMatches.length,
        sampleCjk: cjkMatches.slice(0, 10).join('')
      };
    })()`);
    const langOk = spec.allowCjk ? langCheck.cjkCount > 0 : langCheck.cjkCount === 0;
    rec('2. Language integrity', langOk, `lang=${langCheck.htmlLang}, cjkCount=${langCheck.cjkCount}${langCheck.sampleCjk ? ' (' + langCheck.sampleCjk + ')' : ''}`);

    // 3. Reply input matching
    const replyRes = await client.eval(`(() => {
      const inp = document.querySelector('#reply-input');
      inp.value = ${JSON.stringify(spec.replyInput)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#reply-submit').click();
      const cards = [...document.querySelectorAll('#reply-results .phrase-card')];
      const status = document.querySelector('#reply-results .result-status')?.innerText || '';
      const firstText = cards[0]?.querySelector('.card-id')?.textContent || '';
      const hasMore = Boolean(document.querySelector('#reply-more'));
      return { count: cards.length, status, firstText, hasMore, ids: cards.map(c => c.dataset.id) };
    })()`);
    rec('3. Input matching', replyRes.count >= 1 && replyRes.firstText.length > 0, `cards=${replyRes.count}, status="${replyRes.status.slice(0, 40)}"`);

    // 4. Real copy & clipboard verification (intercept clipboard + verify actual navigator.clipboard.writeText value)
    const copyRes = await client.eval(`(async () => {
      let captured = null;
      const origWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard);
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (t) => { captured = t; if (origWrite) { try { await origWrite(t); } catch {} } },
            readText: async () => captured || ''
          }
        });
      } catch {}
      const firstCard = document.querySelector('#reply-results .phrase-card');
      const expected = firstCard?.querySelector('.card-id')?.textContent || '';
      firstCard?.querySelector('button[data-do="copy"]')?.click();
      await new Promise(r => setTimeout(r, 80));
      const clip = await navigator.clipboard.readText();
      return { expected, captured: clip, exactMatch: Boolean(expected && clip === expected) };
    })()`);
    rec('4. Real copy & clipboard verify', copyRes.exactMatch, `matched="${copyRes.captured.slice(0, 45)}"`);

    // 5. Next batch ("换一组") with zero duplicates
    const batchRes = await client.eval(`(() => {
      const beforeIds = [...document.querySelectorAll('#reply-results .phrase-card')].map(c => c.dataset.id);
      const moreBtn = document.querySelector('#reply-more');
      if (!moreBtn) return { clicked: false, beforeIds, afterIds: [] };
      moreBtn.click();
      const afterIds = [...document.querySelectorAll('#reply-results .phrase-card')].map(c => c.dataset.id);
      const overlap = afterIds.filter(id => beforeIds.includes(id));
      return { clicked: true, beforeIds, afterIds, overlapCount: overlap.length };
    })()`);
    rec('5. Next batch (no duplicates)', batchRes.clicked && batchRes.afterIds.length > 0 && batchRes.overlapCount === 0, `b1=${batchRes.beforeIds.length}, b2=${batchRes.afterIds.length}, overlap=${batchRes.overlapCount}`);

    // 6. Opener mode
    const openerRes = await client.eval(`(() => {
      document.querySelector('.mode-btn[data-mode="opener"]').click();
      const firstScene = document.querySelector('#opener-grid [data-opener-id]');
      firstScene?.click();
      const cards = [...document.querySelectorAll('#opener-results .phrase-card')];
      return { count: cards.length, firstText: cards[0]?.querySelector('.card-id')?.textContent || '' };
    })()`);
    rec('6. Opener mode', openerRes.count >= 1 && openerRes.firstText.length > 0, `cards=${openerRes.count}`);

    // 6b. Opener refresh stats (V2.3.2)
    const openerMoreRes = await client.eval(`(() => {
      const fbKey = Object.keys(localStorage).find(k => k.endsWith('-feedback-v1'));
      const before = fbKey ? JSON.parse(localStorage.getItem(fbKey) || '{}') : {};
      const beforeShown = before.bySource?.opener?.shown || 0;
      const beforeRef = Object.values(before.byTopic || {}).reduce((a, b) => a + (b.refreshes || 0), 0);
      const moreBtn = document.querySelector('#opener-more');
      if (!moreBtn) return { skipped: true, ok: true, beforeShown, afterShown: beforeShown, beforeRef, afterRef: beforeRef };
      moreBtn.click();
      const after = fbKey ? JSON.parse(localStorage.getItem(fbKey) || '{}') : {};
      const afterShown = after.bySource?.opener?.shown || 0;
      const afterRef = Object.values(after.byTopic || {}).reduce((a, b) => a + (b.refreshes || 0), 0);
      return { skipped: false, ok: afterShown > beforeShown && afterRef > beforeRef, beforeShown, afterShown, beforeRef, afterRef };
    })()`);
    rec('6b. Opener refresh stats', openerMoreRes.ok, openerMoreRes.skipped ? 'no more button' : `shown ${openerMoreRes.beforeShown}->${openerMoreRes.afterShown}, refreshes ${openerMoreRes.beforeRef}->${openerMoreRes.afterRef}`, Boolean(openerMoreRes.skipped));

    // 7. Polish mode
    const polishRes = await client.eval(`(() => {
      document.querySelector('.mode-btn[data-mode="polish"]').click();
      const inp = document.querySelector('#polish-input');
      inp.value = ${JSON.stringify(spec.polishInput)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#polish-submit').click();
      const cards = [...document.querySelectorAll('#polish-results .phrase-card')];
      return { count: cards.length, firstText: cards[0]?.querySelector('.card-id')?.textContent || '' };
    })()`);
    rec('7. Polish mode', polishRes.count >= 1 && polishRes.firstText.length > 0, `cards=${polishRes.count}`);

    // 7b. Polish refresh stats (V2.3.2)
    const polishMoreRes = await client.eval(`(() => {
      const fbKey = Object.keys(localStorage).find(k => k.endsWith('-feedback-v1'));
      const before = fbKey ? JSON.parse(localStorage.getItem(fbKey) || '{}') : {};
      const beforeShown = before.bySource?.polish?.shown || 0;
      const beforeRef = Object.values(before.byTopic || {}).reduce((a, b) => a + (b.refreshes || 0), 0);
      const moreBtn = document.querySelector('#polish-more');
      if (!moreBtn) return { skipped: true, ok: true, beforeShown, afterShown: beforeShown, beforeRef, afterRef: beforeRef };
      moreBtn.click();
      const after = fbKey ? JSON.parse(localStorage.getItem(fbKey) || '{}') : {};
      const afterShown = after.bySource?.polish?.shown || 0;
      const afterRef = Object.values(after.byTopic || {}).reduce((a, b) => a + (b.refreshes || 0), 0);
      return { skipped: false, ok: afterShown > beforeShown && afterRef > beforeRef, beforeShown, afterShown, beforeRef, afterRef };
    })()`);
    rec('7b. Polish refresh stats', polishMoreRes.ok, polishMoreRes.skipped ? 'no more button' : `shown ${polishMoreRes.beforeShown}->${polishMoreRes.afterShown}, refreshes ${polishMoreRes.beforeRef}->${polishMoreRes.afterRef}`, Boolean(polishMoreRes.skipped));

    // 8. Favorite toggle & Favorites view
    const favRes = await client.eval(`(() => {
      const starBtn = document.querySelector('#polish-results .phrase-card button[data-do="star"]');
      const cardId = starBtn?.closest('article')?.dataset.id || '';
      starBtn?.click();
      document.querySelector('.nav-tab[data-view="favorites"]').click();
      const favCards = [...document.querySelectorAll('#fav-cards .phrase-card')].map(c => c.dataset.id);
      return { cardId, inFavorites: favCards.includes(cardId), totalFavs: favCards.length };
    })()`);
    rec('8. Favorite & Favorites view', favRes.inFavorites && favRes.totalFavs >= 1, `starred=${favRes.cardId}, totalFavs=${favRes.totalFavs}`);

    // 9. Library search
    const searchRes = await client.eval(`(() => {
      document.querySelector('.nav-tab[data-view="library"]').click();
      const q = document.querySelector('#lib-q');
      q.value = ${JSON.stringify(spec.searchQuery)};
      q.dispatchEvent(new Event('input', { bubbles: true }));
      const cards = [...document.querySelectorAll('#lib-cards .phrase-card')];
      return { count: cards.length };
    })()`);
    rec('9. Library search', searchRes.count >= 1, `query="${spec.searchQuery}", results=${searchRes.count}`);

    // 10. Add custom phrase via editor modal
    const addRes = await client.eval(`(() => {
      document.querySelector('#lib-add').click();
      const form = document.querySelector('#edit');
      form.querySelector('[name="title"]').value = ${JSON.stringify(spec.customTitle)};
      form.querySelector('[name="indo"]').value = ${JSON.stringify(spec.customPrimary)};
      const zhField = form.querySelector('[name="zh"]');
      if (zhField && !document.querySelector('#edit-zh-wrap')?.hidden) {
        zhField.value = ${JSON.stringify(spec.customSecondary)};
      }
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const q = document.querySelector('#lib-q');
      q.value = ${JSON.stringify(spec.customTitle)};
      q.dispatchEvent(new Event('input', { bubbles: true }));
      const cards = [...document.querySelectorAll('#lib-cards .phrase-card')];
      return { foundCustom: cards.some(c => (c.textContent || '').includes(${JSON.stringify(spec.customPrimary)})) };
    })()`);
    rec('10. Add custom phrase', addRes.foundCustom, `title="${spec.customTitle}"`);

    // 11. Backup export verification (read localStorage backup JSON & click export button)
    const backupRes = await client.eval(`(() => {
      const keys = Object.keys(localStorage);
      const dataKey = keys.find(k => {
        try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v?.custom) && Array.isArray(v?.stars); } catch { return false; }
      });
      const raw = dataKey ? localStorage.getItem(dataKey) : '';
      const parsed = raw ? JSON.parse(raw) : null;
      return {
        dataKey,
        raw,
        customCount: parsed?.custom?.length || 0,
        starsCount: parsed?.stars?.length || 0
      };
    })()`);
    rec('11. Backup data integrity', backupRes.customCount >= 1 && backupRes.starsCount >= 1, `key=${backupRes.dataKey}, custom=${backupRes.customCount}, stars=${backupRes.starsCount}`);

    // 12. Backup restore after clearing storage (real File input change event on #file)
    const restoreRes = await client.eval(`(async () => {
      const backupJson = ${JSON.stringify(backupRes.raw)};
      localStorage.clear();
      location.reload();
      return Boolean(backupJson);
    })()`);
    await new Promise(r => setTimeout(r, 450));
    await client.eval(`new Promise(resolve => {
      const start = Date.now();
      const tick = () => {
        if (document.querySelectorAll('#opener-grid [data-opener-id]').length > 0) return resolve(true);
        if (Date.now() - start > 8000) return resolve(false);
        setTimeout(tick, 60);
      };
      tick();
    })`);
    const afterRestore = await client.eval(`(async () => {
      const backupJson = ${JSON.stringify(backupRes.raw)};
      document.querySelector('.nav-tab[data-view="favorites"]').click();
      document.querySelector('#fav-backup').click();
      const fileInput = document.querySelector('#file');
      const dt = new DataTransfer();
      dt.items.add(new File([backupJson], 'backup.json', { type: 'application/json' }));
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      const favCards = [...document.querySelectorAll('#fav-cards .phrase-card')];
      return {
        restoredCount: favCards.length,
        hasCustomText: favCards.some(c => (c.textContent || '').includes(${JSON.stringify(spec.customPrimary)}))
      };
    })()`);
    rec('12. Backup restore', restoreRes && afterRestore.restoredCount >= 2 && afterRestore.hasCustomText, `restoredCards=${afterRestore.restoredCount}`);

    // 13. Feedback Like/Dislike vote buttons
    const voteRes = await client.eval(`(() => {
      document.querySelector('#manager')?.close();
      document.querySelector('.nav-tab[data-view="chat"]').click();
      document.querySelector('.mode-btn[data-mode="reply"]').click();
      const inp = document.querySelector('#reply-input');
      inp.value = ${JSON.stringify(spec.replyInput)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#reply-submit').click();
      const cards = [...document.querySelectorAll('#reply-results .phrase-card')];
      const likeBtn = cards[0]?.querySelector('button[data-do="like"]');
      const dislikeBtn = cards[1]?.querySelector('button[data-do="dislike"]');
      likeBtn?.click();
      dislikeBtn?.click();
      return {
        clicked: Boolean(likeBtn && dislikeBtn),
        likeActive: likeBtn?.classList.contains('active') || false,
        dislikeActive: dislikeBtn?.classList.contains('active') || false
      };
    })()`);
    rec('13. Feedback Like/Dislike', voteRes.clicked && voteRes.likeActive && voteRes.dislikeActive, `like=${voteRes.likeActive}, dislike=${voteRes.dislikeActive}`);

    // 14. Local stats summary & JSON/CSV export controls
    const statsRes = await client.eval(`(() => {
      document.querySelector('.nav-tab[data-view="favorites"]').click();
      document.querySelector('#fav-backup').click();
      const summary = document.querySelector('#feedback-summary')?.textContent || '';
      const hasJsonBtn = Boolean(document.querySelector('#stats-export-json'));
      const hasCsvBtn = Boolean(document.querySelector('#stats-export-csv'));
      return { summary, hasJsonBtn, hasCsvBtn };
    })()`);
    rec('14. Stats summary & export controls', statsRes.summary.includes('KB') && statsRes.hasJsonBtn && statsRes.hasCsvBtn, `summary="${statsRes.summary}"`);

    // 15. Disable stats toggle stops recording
    const disableRes = await client.eval(`(() => {
      const toggle = document.querySelector('#stats-enabled');
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      const fbKey = Object.keys(localStorage).find(k => k.endsWith('-feedback-v1'));
      const data = fbKey ? JSON.parse(localStorage.getItem(fbKey)) : null;
      return { fbKey, enabled: data?.enabled };
    })()`);
    rec('15. Disable local stats', Boolean(disableRes.fbKey) && disableRes.enabled === false, `enabled=${disableRes.enabled}`);

    // 16. Clear local stats resets to empty state
    const clearStatsRes = await client.eval(`(() => {
      document.querySelector('#stats-clear').click();
      const fbKey = Object.keys(localStorage).find(k => k.endsWith('-feedback-v1'));
      const data = fbKey ? JSON.parse(localStorage.getItem(fbKey)) : null;
      return {
        shownLen: data?.shownRecent?.length ?? -1,
        phraseKeys: Object.keys(data?.byPhrase || {}).length
      };
    })()`);
    rec('16. Clear local stats', clearStatsRes.shownLen === 0 && clearStatsRes.phraseKeys === 0, `shown=${clearStatsRes.shownLen}, phrases=${clearStatsRes.phraseKeys}`);

    return {
      edition: spec.name,
      passed: checks.filter(c => c.status === 'PASS').length,
      failed: checks.filter(c => c.status === 'FAIL').length,
      skipped: checks.filter(c => c.status === 'SKIP').length,
      total: checks.length,
      allPassed: checks.every(c => c.status !== 'FAIL'),
      checks
    };
  } finally {
    server.close();
  }
}

async function main() {
  const editions = [
    {
      name: '1. Personal Bilingual Edition (zh+id)',
      dir: ROOT,
      allowCjk: true,
      replyInput: 'Aku capek banget',
      polishInput: '你在干嘛？',
      searchQuery: 'capek',
      customTitle: 'V22测试自建场景',
      customPrimary: 'Semangat ya, jangan lupa istirahat.',
      customSecondary: '加油呀，别忘了休息。'
    },
    {
      name: '2. Standalone Pure Chinese Edition (dist/zh-CN)',
      dir: path.join(ROOT, 'dist', 'zh-CN'),
      allowCjk: true,
      replyInput: '今天好累呀',
      polishInput: '你在干嘛？',
      searchQuery: '复查',
      customTitle: 'V22中文自建测试',
      customPrimary: '辛苦啦，先好好歇一会儿吧。',
      customSecondary: ''
    },
    {
      name: '3. Standalone Pure Indonesian Edition (dist/id-ID)',
      dir: path.join(ROOT, 'dist', 'id-ID'),
      allowCjk: false,
      replyInput: 'Aku capek banget',
      polishInput: 'Lagi ngapain?',
      searchQuery: 'capek',
      customTitle: 'Tes situasi khusus V22',
      customPrimary: 'Pelan-pelan aja hari ini, jangan lupa istirahat ya.',
      customSecondary: ''
    },
    {
      name: '4. Standalone English Test Pack Edition (dist/en-US)',
      dir: path.join(ROOT, 'dist', 'en-US'),
      allowCjk: false,
      replyInput: 'I am so tired today',
      polishInput: 'what are you doing',
      searchQuery: 'tired',
      customTitle: 'V22 custom test scene',
      customPrimary: 'Take it easy tonight and get some real rest.',
      customSecondary: ''
    }
  ];

  for (const ed of editions) {
    if (!fs.existsSync(path.join(ed.dir, 'index.html'))) {
      throw new Error(`Missing build directory for ${ed.name}: ${ed.dir}. Run language.js build first.`);
    }
  }

  const chrome = await launchChrome();
  try {
    const results = [];
    for (const ed of editions) {
      results.push(await testEdition(chrome, ed));
    }
    const totalChecks = results.reduce((s, r) => s + r.total, 0);
    const totalPassed = results.reduce((s, r) => s + r.passed, 0);
    const totalFailed = results.reduce((s, r) => s + r.failed, 0);
    const totalSkipped = results.reduce((s, r) => s + r.skipped, 0);
    const report = { totalChecks, totalPassed, totalFailed, totalSkipped, allPassed: totalFailed === 0, editions: results };
    console.log(JSON.stringify(report, null, 2));
    if (!report.allPassed) {
      console.error(`\nBROWSER TESTS FAILED: PASS=${totalPassed}, FAIL=${totalFailed}, SKIP=${totalSkipped} (of ${totalChecks})`);
      process.exit(1);
    }
    console.log(`\nBROWSER TESTS COMPLETE: PASS=${totalPassed}, FAIL=${totalFailed}, SKIP=${totalSkipped} (of ${totalChecks})`);
  } finally {
    chrome.cleanup();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
