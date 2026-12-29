(function () {
  'use strict';

  const M = window.LiaoMatcher;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

  const STORAGE_KEY = 'liaoliangju-id-v1';
  const PREFS_KEY = 'liaoliangju-prefs-v1';
  const LEVELS = ['初识', '熟悉', '暧昧'];
  const CUSTOM_FIELDS = ['title', 'zh', 'indo', 'when', 'nextid', 'nextzh'];

  const PATHS = {
    grid: 'M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z',
    plus: 'M5 12H19M12 5V19',
    star: 'M12 3C8-1 1 4 3 10Q4 14 12 21Q20 14 21 10C23 4 16-1 12 3Z',
    search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5M16 16L21 21',
    copy: 'M9 8H19Q21 8 21 10V19Q21 21 19 21H10Q8 21 8 19V10Q8 8 9 8M4 15H3V4Q3 3 4 3H15V4',
    book: 'M4 5Q4 3 6 3H20V21H6Q4 21 4 19ZM4 18Q4 16 6 16H20M9 3V10L12 8L15 10V3',
    chat: 'M21 11Q21 3 12 3T3 11Q3 15 6 17L5 21L10 19H12Q21 19 21 11ZM8 10H16M8 14H12',
    clock: 'M3 11A9 9 0 1 0 6 5L3 8M3 3V8H8M12 7V12L15 14',
    sun: 'M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
    spark: 'M10 3Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 3ZM19 2V8M16 5H22',
    cup: 'M3 8H17V14Q17 20 10 20T3 14ZM17 9Q22 8 22 12T17 15M7 3V5M12 3V5',
    wave: 'M2 7Q5 3 10 7T22 7M2 13Q5 9 10 13T22 13M2 19Q5 15 10 19T22 19',
    dice: 'M5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3M7 7H7.6M12 12H12.6M16.5 17H17',
    down: 'M6 9L12 15L18 9',
    up: 'M6 15L12 9L18 15',
    save: 'M12 3V15M7 10L12 15L17 10M3 15V20H21V15',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-2.5a7.7 7.7 0 0 0 0-1l1.9-1.5-1.8-3.2-2.3.8a7.4 7.4 0 0 0-.9-.5L15.9 3h-3.8l-.4 2.1a7.4 7.4 0 0 0-.9.5l-2.3-.8L6.7 8l1.9 1.5a7.7 7.7 0 0 0 0 1L6.7 12l1.8 3.2 2.3-.8c.3.2.6.4.9.5l.4 2.1h3.8l.4-2.1c.3-.1.6-.3.9-.5l2.3.8 1.8-3.2-1.9-1.5Z',
    paste: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z',
    refresh: 'M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5'
  };

  const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[n] || PATHS.chat}"/></svg>`;

  const TONE_CLASS = {
    '体贴': 'tone-green', '关心': 'tone-green', '尊重': 'tone-green', '安全': 'tone-green', '放心': 'tone-green', '温和': 'tone-green', '温柔': 'tone-green', '接受': 'tone-green', '认同': 'tone-green', '自然': 'tone-green', '简短': 'tone-green', '坦诚': 'tone-green', '关怀': 'tone-green', '理解': 'tone-green', '诚实': 'tone-green',
    '共情': 'tone-purple', '陪伴': 'tone-purple', '倾听': 'tone-purple', '走心': 'tone-purple', '暖心': 'tone-purple', '支持': 'tone-purple', '收尾': 'tone-purple', '闲聊': 'tone-purple', '换话题': 'tone-purple', '站队': 'tone-purple', '请教': 'tone-purple', '怀念': 'tone-purple',
    '有趣': 'tone-coral', '轻松': 'tone-coral', '调侃': 'tone-coral', '互动': 'tone-coral', '游戏': 'tone-coral', '好奇': 'tone-coral', '想象': 'tone-coral', '认可': 'tone-coral', '庆祝': 'tone-coral',
    '暧昧': 'tone-rose', '亲密': 'tone-rose', '直球': 'tone-rose', '欣赏': 'tone-rose', '夸奖': 'tone-rose', '细节': 'tone-rose', '真诚': 'tone-rose'
  };

  // State
  let cats = [];
  let menu = [];
  let basePhrases = [];
  let phraseMap = new Map();
  let replyTopics = [];
  let openersData = { scenarios: [] };
  let polishData = { intents: [] };
  let catalogMap = new Map(); // All items by stable ID (chat-*, rep-*, open-*, pol-*)

  let custom = [];
  let stars = new Set();
  let persist = true;
  let editingId = null;
  let toastTimer = null;

  const prefs = {
    stage: 1,
    personality: 'unknown',
    goal: 'auto'
  };

  const ui = {
    view: 'chat',
    mode: 'reply',
    reply: {
      manualTopicId: '',
      result: null,
      seenIds: new Set(),
      batch: []
    },
    opener: {
      scenarioId: '',
      result: null,
      seenIds: new Set(),
      batch: []
    },
    polish: {
      manualIntentId: '',
      result: null,
      seenIds: new Set(),
      batch: []
    },
    library: {
      category: '',
      favOnly: false,
      nextOnly: false,
      randomID: null
    },
    favorites: {
      tab: 'all'
    }
  };

  function hydrateIcons() {
    $$('.nav-icon[data-icon]').forEach(el => {
      el.innerHTML = icon(el.dataset.icon);
    });
  }

  function toast(msg) {
    clearTimeout(toastTimer);
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    toastTimer = setTimeout(() => { el.hidden = true; }, 2300);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制印尼语');
      return;
    } catch {}
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    t.remove();
    if (ok) {
      toast('已复制印尼语');
      return;
    }
    $('#manual textarea').value = text;
    $('#manual').showModal();
    $('#manual textarea').select();
  }

  // Persistence (backward-compatible with liaoliangju-id-v1)
  function migrateCustomItem(x) {
    if (x && typeof x === 'object' && x.cat === '她回得很短') {
      return { ...x, cat: '回得很短' };
    }
    return x;
  }

  function isValidCustom(x) {
    return x &&
      typeof x.id === 'string' &&
      /^u[a-z0-9-]{5,80}$/.test(x.id) &&
      cats.includes(x.cat) &&
      LEVELS.includes(x.level) &&
      CUSTOM_FIELDS.every(k => typeof x[k] === 'string' && x[k].length <= 2000) &&
      x.title.trim() && x.zh.trim() && x.indo.trim() &&
      ((!x.when && !x.nextzh && !x.nextid) || (x.when && x.nextzh && x.nextid));
  }

  function getKnownIds() {
    const ids = new Set(catalogMap.keys());
    for (const c of custom) ids.add(c.id);
    return ids;
  }

  function mergeBackup(obj) {
    const migratedCustom = Array.isArray(obj?.custom) ? obj.custom.map(migrateCustomItem) : null;
    if (!obj || obj.format !== STORAGE_KEY || !migratedCustom || !migratedCustom.every(isValidCustom) || !Array.isArray(obj.stars)) {
      throw new Error('invalid backup format');
    }
    const existingCustom = new Set(custom.map(x => x.id));
    for (const x of migratedCustom) {
      if (!existingCustom.has(x.id)) {
        custom.push(x);
        existingCustom.add(x.id);
      }
    }
    const known = getKnownIds();
    for (const id of obj.stars) {
      if (known.has(id)) stars.add(id);
    }
  }

  function buildBackup() {
    return { format: STORAGE_KEY, custom, stars: [...stars] };
  }

  function saveUserData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(buildBackup()));
      persist = true;
    } catch {
      persist = false;
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (M.STAGES.some(s => s.id === saved.stage)) prefs.stage = saved.stage;
      if (M.PERSONALITIES.some(p => p.id === saved.personality)) prefs.personality = saved.personality;
    } catch {}
  }

  function savePrefs() {
    try {
      // Only persist stage & personality; goal is session-only per spec
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        stage: prefs.stage,
        personality: prefs.personality
      }));
    } catch {}
  }

  function renderPrefSummary() {
    const stageObj = M.STAGES.find(s => s.id === prefs.stage) || M.STAGES[0];
    const persObj = M.PERSONALITIES.find(p => p.id === prefs.personality) || M.PERSONALITIES[0];
    const goalObj = M.GOALS.find(g => g.id === prefs.goal) || M.GOALS[0];
    $('#pref-summary-pills').innerHTML =
      `<span class="pref-pill">${esc(stageObj.label)}</span>` +
      `<span class="pref-pill subtle">性格：${esc(persObj.label)}</span>` +
      `<span class="pref-pill subtle">${esc(goalObj.label)}</span>`;
  }

  function renderPrefDialog() {
    $('#pref-stage-group').innerHTML = M.STAGES.map(s =>
      `<button type="button" class="pref-opt ${prefs.stage === s.id ? 'selected' : ''}" data-pref-stage="${s.id}">${esc(s.label)}</button>`
    ).join('');
    $('#pref-personality-group').innerHTML = M.PERSONALITIES.map(p =>
      `<button type="button" class="pref-opt ${prefs.personality === p.id ? 'selected' : ''}" data-pref-pers="${p.id}">${esc(p.label)}</button>`
    ).join('');
    $('#pref-goal-group').innerHTML = M.GOALS.map(g =>
      `<button type="button" class="pref-opt ${prefs.goal === g.id ? 'selected' : ''}" data-pref-goal="${g.id}">${esc(g.label)}</button>`
    ).join('');
  }

  function onPrefsChanged() {
    savePrefs();
    renderPrefSummary();
    renderPrefDialog();
    // Re-evaluate active chat results with a fresh batch when preferences change
    if (ui.mode === 'reply' && ui.reply.result && ui.reply.result.status === 'matched') {
      runReply(true);
    } else if (ui.mode === 'opener' && ui.opener.scenarioId) {
      runOpener(ui.opener.scenarioId, true);
    } else if (ui.mode === 'polish' && ui.polish.result && ui.polish.result.status === 'matched') {
      runPolish(true);
    }
  }

  // Build unified catalog so favorites & backup support all stable IDs
  function buildCatalog() {
    catalogMap = new Map();
    for (const p of basePhrases) {
      catalogMap.set(p.id, {
        id: p.id,
        sourceType: 'library',
        sourceLabel: p.cat,
        tone: p.level,
        situation: p.title,
        indo: p.indo,
        zh: p.zh,
        when: p.when,
        nextid: p.nextid,
        nextzh: p.nextzh
      });
    }
    for (const t of replyTopics) {
      for (const o of t.options) {
        if (!o.ref && o.optionId) {
          catalogMap.set(o.optionId, {
            id: o.optionId,
            sourceType: 'recommend',
            sourceLabel: '帮我回复 · ' + t.name,
            tone: o.tone || '自然',
            situation: t.name,
            indo: o.id,
            zh: o.zh,
            when: o.followUp?.expectedReply || '',
            nextid: o.followUp?.text?.id || '',
            nextzh: o.followUp?.text?.zh || ''
          });
        }
      }
    }
    for (const s of openersData.scenarios || []) {
      for (const o of s.options || []) {
        if (!o.ref && o.optionId) {
          catalogMap.set(o.optionId, {
            id: o.optionId,
            sourceType: 'recommend',
            sourceLabel: '帮我开场 · ' + s.label,
            tone: o.tone || '自然',
            situation: s.label,
            indo: o.id,
            zh: o.zh,
            when: o.followUp?.expectedReply || '',
            nextid: o.followUp?.text?.id || '',
            nextzh: o.followUp?.text?.zh || ''
          });
        }
      }
    }
    for (const it of polishData.intents || []) {
      for (const o of it.options || []) {
        if (o.optionId) {
          catalogMap.set(o.optionId, {
            id: o.optionId,
            sourceType: 'recommend',
            sourceLabel: '帮我润色 · ' + it.label,
            tone: o.tone || '自然',
            situation: '润色：' + it.label,
            indo: o.id,
            zh: o.zh,
            when: '',
            nextid: '',
            nextzh: ''
          });
        }
      }
    }
  }

  // Batch helper: take up to 3 unseen options
  function takeNextBatch(allOptions, seenSet, reset) {
    if (reset) seenSet.clear();
    const unseen = allOptions.filter(o => !seenSet.has(o.id));
    const batch = unseen.slice(0, 3);
    for (const item of batch) seenSet.add(item.id);
    const remaining = allOptions.filter(o => !seenSet.has(o.id)).length;
    return { batch, remaining };
  }

  function renderRecommendationCard(item) {
    const liked = stars.has(item.id);
    const toneClass = TONE_CLASS[item.tone] || 'tone-purple';
    return `
      <article class="phrase-card" data-id="${esc(item.id)}">
        <div class="card-top">
          <div class="card-meta">
            <span class="tone-tag ${toneClass}">${esc(item.tone)}</span>
          </div>
          <button type="button" class="icon-btn ${liked ? 'saved' : ''}" data-do="star" aria-label="${liked ? '取消收藏' : '收藏这条'}" aria-pressed="${liked}">${icon('star')}</button>
        </div>
        <div class="card-id" lang="id">${esc(item.indo)}</div>
        <p class="card-zh">${esc(item.zh)}</p>
        <div class="card-foot">
          <div class="card-foot-left">
            ${item.when ? `<button type="button" class="next-btn" aria-expanded="false" data-do="next">怎么接 ${icon('down')}</button>` : ''}
          </div>
          <div class="card-foot-right">
            <button type="button" class="copy-btn" data-do="copy">${icon('copy')}复制印尼语</button>
          </div>
        </div>
        ${item.when ? `
          <div class="follow-box" hidden>
            <div class="follow-label">对方可能回应：${esc(item.when)}</div>
            <div class="card-id" lang="id">${esc(item.nextid)}</div>
            <p class="card-zh">${esc(item.nextzh)}</p>
            <button type="button" class="copy-btn" data-do="copy2">${icon('copy')}复制下一句</button>
          </div>` : ''}
      </article>`;
  }

  // --- MODE 1: REPLY ---
  function setReplyCompact(compact) {
    $('#reply-hero').hidden = compact;
    $('#reply-samples-box').hidden = compact;
  }

  function runReply(resetSeen = true) {
    const raw = $('#reply-input').value;
    const res = M.matchReply(raw, replyTopics, phraseMap, prefs, ui.reply.manualTopicId);
    ui.reply.result = res;
    const box = $('#reply-results');

    if (res.status === 'empty') {
      box.hidden = true;
      box.innerHTML = '';
      setReplyCompact(false);
      return;
    }

    setReplyCompact(true);
    box.hidden = false;

    if (res.status === 'ambiguous') {
      box.innerHTML = `
        <div class="fallback-box">
          <h3>需要确认一下上文</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${res.suggestions.map(t => `<button type="button" class="chip" data-pick-topic="${esc(t.id)}">${esc(t.name)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <select class="inline-select" id="reply-topic-fallback" aria-label="手动选择其他情境">
              <option value="">或选择其他情境…</option>
              ${replyTopics.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
            </select>
            <button type="button" data-go-library="${esc(raw.trim())}">去话术库搜一下</button>
          </div>
        </div>`;
      return;
    }

    if (res.status === 'unmatched') {
      const quickTopics = replyTopics.slice(0, 8);
      box.innerHTML = `
        <div class="fallback-box">
          <h3>${res.negated ? '检测到否定表达，暂未自动套用' : '暂时没找到直接匹配的情境'}</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${quickTopics.map(t => `<button type="button" class="chip" data-pick-topic="${esc(t.id)}">${esc(t.name)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <select class="inline-select" id="reply-topic-fallback" aria-label="选择全部情境">
              <option value="">查看全部 ${replyTopics.length} 个情境…</option>
              ${replyTopics.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
            </select>
            <button type="button" data-go-library="${esc(raw.trim())}">去话术库搜索</button>
          </div>
        </div>`;
      return;
    }

    const { batch, remaining } = takeNextBatch(res.options, ui.reply.seenIds, resetSeen);
    ui.reply.batch = batch;
    renderReplyBatch(res, batch, remaining);
  }

  function renderReplyBatch(res, batch, remaining) {
    const box = $('#reply-results');
    const safetyTip = res.safety ? ' · 已优先给出尊重边界、不打扰的回应' : '';
    const topicOptionsHtml = replyTopics.map(t =>
      `<option value="${esc(t.id)}" ${t.id === res.topic.id ? 'selected' : ''}>${esc(t.name)}</option>`
    ).join('');

    box.innerHTML = `
      <div class="result-status ${res.safety ? 'safety' : ''}">
        <div>${res.manual ? '已选情境：' : '识别情境：'}<strong>${esc(res.topic.name)}</strong>${esc(safetyTip)}</div>
        <div class="status-controls">
          <select class="inline-select" id="reply-topic-switch" aria-label="切换情境">${topicOptionsHtml}</select>
        </div>
      </div>
      ${batch.length ? `<div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>` : `
        <div class="fallback-box">
          <h3>当前关系阶段暂无更多候选</h3>
          <p>可以调整右上角关系阶段，或切换其他情境。</p>
        </div>`}
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="reply-more">${icon('refresh')}换一组（还有 ${remaining} 条）</button>`
          : (res.options.length > 0 ? `<span class="batch-hint">已看完，换个方向试试</span>` : '')}
      </div>`;
  }

  // --- MODE 2: OPENER ---
  function renderOpenerGrid() {
    $('#opener-grid').innerHTML = (openersData.scenarios || []).map(s => `
      <button type="button" class="scenario-card ${ui.opener.scenarioId === s.id ? 'active' : ''}" data-opener-id="${esc(s.id)}">
        <div class="scenario-head">${icon(s.icon || 'chat')}<span>${esc(s.label)}</span></div>
        <div class="scenario-sub">${esc(s.subtitle)}</div>
      </button>`
    ).join('');
  }

  function runOpener(scenarioId, resetSeen = true) {
    ui.opener.scenarioId = scenarioId;
    renderOpenerGrid();
    const res = M.getOpeners(scenarioId, openersData, phraseMap, prefs);
    ui.opener.result = res;
    $('#opener-hero').hidden = true;
    const box = $('#opener-results');
    box.hidden = false;

    const { batch, remaining } = takeNextBatch(res.options, ui.opener.seenIds, resetSeen);
    ui.opener.batch = batch;
    renderOpenerBatch(res, batch, remaining);
  }

  function renderOpenerBatch(res, batch, remaining) {
    const box = $('#opener-results');
    box.innerHTML = `
      <div class="result-status">
        <div>开场场景：<strong>${esc(res.scenario?.label || '')}</strong></div>
        <span class="batch-hint">按当前关系阶段筛选</span>
      </div>
      <div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="opener-more">${icon('refresh')}换一组（还有 ${remaining} 条）</button>`
          : `<span class="batch-hint">已看完，换个方向试试</span>`}
      </div>`;
  }

  // --- MODE 3: POLISH ---
  function setPolishCompact(compact) {
    $('#polish-hero').hidden = compact;
    $('#polish-samples-box').hidden = compact;
  }

  function runPolish(resetSeen = true) {
    const raw = $('#polish-input').value;
    const res = M.matchPolish(raw, polishData, prefs, ui.polish.manualIntentId);
    ui.polish.result = res;
    const box = $('#polish-results');

    if (res.status === 'empty') {
      box.hidden = true;
      box.innerHTML = '';
      setPolishCompact(false);
      return;
    }

    setPolishCompact(true);
    box.hidden = false;

    if (res.status === 'unmatched') {
      box.innerHTML = `
        <div class="fallback-box">
          <h3>暂时没找到贴切说法</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${(res.suggestedIntents || []).map(it => `<button type="button" class="chip" data-pick-intent="${esc(it.id)}">${esc(it.label)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <button type="button" data-go-library="${esc(raw.trim())}">去话术库搜关键词</button>
          </div>
        </div>`;
      return;
    }

    const { batch, remaining } = takeNextBatch(res.options, ui.polish.seenIds, resetSeen);
    ui.polish.batch = batch;
    renderPolishBatch(res, batch, remaining);
  }

  function renderPolishBatch(res, batch, remaining) {
    const box = $('#polish-results');
    const intentOptionsHtml = (polishData.intents || []).map(it =>
      `<option value="${esc(it.id)}" ${it.id === res.intent.id ? 'selected' : ''}>${esc(it.label)}</option>`
    ).join('');

    box.innerHTML = `
      <div class="result-status">
        <div>原意匹配：<strong>${esc(res.intent.label)}</strong>（保留原意与时间）</div>
        <div class="status-controls">
          <select class="inline-select" id="polish-intent-switch" aria-label="切换润色意图">${intentOptionsHtml}</select>
        </div>
      </div>
      <div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="polish-more">${icon('refresh')}换一组（还有 ${remaining} 条）</button>`
          : `<span class="batch-hint">已看完，换个方向试试</span>`}
      </div>`;
  }

  // --- VIEW 2: LIBRARY ---
  function allLibraryPhrases() {
    return [...custom, ...basePhrases];
  }

  function getLibraryMatches() {
    const terms = M.normalizeBase($('#lib-q').value.trim()).split(/\s+/).filter(Boolean);
    const levelVal = $('#lib-level').value;
    const { category, favOnly, nextOnly } = ui.library;

    return allLibraryPhrases().filter(x => {
      if ((favOnly && !stars.has(x.id)) ||
          (nextOnly && !x.when) ||
          (category && (category === '我的新增' ? !String(x.id).startsWith('u') : category !== x.cat)) ||
          (levelVal && x.level !== levelVal)) {
        return false;
      }
      if (!terms.length) return true;
      const hay = M.normalizeBase([x.cat, x.level, ...CUSTOM_FIELDS.map(k => x[k])].join(' '));
      return terms.every(t => hay.includes(t));
    }).sort((a, b) => {
      if (!terms.length) return 0;
      const rank = x => terms.filter(t => M.normalizeBase(x.title + ' ' + x.cat).includes(t)).length;
      return rank(b) - rank(a);
    });
  }

  function renderLibraryCard(x, showOwnActions = true) {
    const own = String(x.id).startsWith('u');
    const liked = stars.has(x.id);
    const catIdx = cats.indexOf(x.cat);
    const tagTone = ['tone-purple', 'tone-green', 'tone-coral', 'tone-rose'][catIdx >= 0 ? catIdx % 4 : 0];

    return `
      <article class="phrase-card" data-id="${esc(x.id)}">
        <div class="card-top">
          <div class="card-meta">
            <span class="tone-tag ${tagTone}">${esc(x.cat || x.sourceLabel || '推荐')}</span>
            <span>${esc(x.level || x.tone || '')}${own ? ' · 自建' : ''}</span>
          </div>
          <div class="card-foot-right">
            ${own && showOwnActions ? `<button type="button" class="icon-btn" data-do="edit" aria-label="编辑">编辑</button><button type="button" class="icon-btn danger-btn" data-do="del" aria-label="删除">删除</button>` : ''}
            <button type="button" class="icon-btn ${liked ? 'saved' : ''}" data-do="star" aria-label="${liked ? '取消收藏' : '收藏这条'}" aria-pressed="${liked}">${icon('star')}</button>
          </div>
        </div>
        ${x.title || x.situation ? `<div class="card-situation">${esc(x.title || x.situation)}</div>` : ''}
        <div class="card-id" lang="id">${esc(x.indo)}</div>
        <p class="card-zh">${esc(x.zh)}</p>
        <div class="card-foot">
          <div class="card-foot-left">
            ${x.when ? `<button type="button" class="next-btn" aria-expanded="false" data-do="next">怎么接 ${icon('down')}</button>` : ''}
          </div>
          <div class="card-foot-right">
            <button type="button" class="copy-btn" data-do="copy">${icon('copy')}复制印尼语</button>
          </div>
        </div>
        ${x.when ? `
          <div class="follow-box" hidden>
            <div class="follow-label">${esc(x.when)}</div>
            <div class="card-id" lang="id">${esc(x.nextid)}</div>
            <p class="card-zh">${esc(x.nextzh)}</p>
            <button type="button" class="copy-btn" data-do="copy2">${icon('copy')}复制下一句</button>
          </div>` : ''}
      </article>`;
  }

  function renderLibrary() {
    const list = allLibraryPhrases();
    const idx = ui.library.category ? menu.indexOf(ui.library.category) : 0;
    const signs = ['grid', 'book', 'chat', 'clock', 'sun', 'wave', 'spark', 'cup', 'star', 'dice'];

    $('#lib-nav').innerHTML = menu.map((s, i) =>
      (i === 2 ? '<div class="aside-caption">聊天场景</div>' : '') +
      `<button type="button" data-cat-idx="${i}" class="${idx === i ? 'selected' : ''}">${icon(signs[i % signs.length])}${esc(s)}<small>${i === 0 ? list.length : i === 1 ? custom.length : list.filter(x => x.cat === s).length}</small></button>`
    ).join('');

    $('#lib-mobile-cat').value = String(idx >= 0 ? idx : 0);
    $('#lib-heading').textContent = menu[idx] || '全部话术';
    $('#lib-desc').textContent = persist
      ? `${cats.length} 个场景 · ${list.length} 组双语话术 · ${stars.size} 条收藏`
      : '临时模式 · 请在关闭前导出个人备份';

    $('#lib-nextonly').classList.toggle('selected', ui.library.nextOnly);
    $('#lib-nextonly').setAttribute('aria-pressed', String(ui.library.nextOnly));
    $('#lib-favonly').classList.toggle('selected', ui.library.favOnly);
    $('#lib-favonly').setAttribute('aria-pressed', String(ui.library.favOnly));

    const found = getLibraryMatches();
    if (!found.some(x => x.id === ui.library.randomID)) ui.library.randomID = null;

    $('#lib-count').textContent = `${found.length} 组`;
    $('#lib-shuffle').disabled = !found.length;
    $('#lib-shuffle').innerHTML = `${icon('dice')}${ui.library.randomID ? '换一句' : '随机一句'}`;

    if (!found.length) {
      $('#lib-cards').innerHTML = `
        <div class="empty-box">
          <strong>${ui.library.favOnly ? '这组筛选里还没有收藏' : ui.library.category === '我的新增' && !custom.length ? '还没有自建话术' : '没有匹配的话术'}</strong>
          <p>试试更短的关键词，或切换其他场景。</p>
          <div class="empty-actions">
            <button type="button" data-do="reset">查看全部</button>
            <button type="button" class="primary" data-do="add">新增话术</button>
          </div>
        </div>`;
      return;
    }

    const displayList = ui.library.randomID ? found.filter(x => x.id === ui.library.randomID) : found;
    $('#lib-cards').innerHTML =
      (ui.library.randomID ? '<div style="grid-column:1/-1"><button type="button" data-do="back">← 返回筛选结果</button></div>' : '') +
      displayList.map(x => renderLibraryCard(x, true)).join('');
  }

  function goLibraryCategory(idx) {
    ui.library.category = idx ? menu[idx] : '';
    $('#lib-q').value = '';
    $('#lib-level').value = '';
    ui.library.favOnly = false;
    ui.library.nextOnly = false;
    ui.library.randomID = null;
    renderLibrary();
  }

  // --- VIEW 3: FAVORITES ---
  function renderFavorites() {
    const tab = ui.favorites.tab;
    $$('[data-fav-tab]').forEach(b => b.classList.toggle('active', b.dataset.favTab === tab));

    const items = [];
    const seen = new Set();

    // Custom phrases first when viewing custom or all
    for (const c of custom) {
      if (tab === 'custom' || (tab === 'all' && (stars.has(c.id) || true))) {
        if (tab === 'custom' || tab === 'all') {
          items.push({ ...c, _kind: 'custom' });
          seen.add(c.id);
        }
      }
    }

    for (const id of stars) {
      if (seen.has(id)) continue;
      const entry = catalogMap.get(id);
      if (!entry) continue;
      if (tab === 'recommend' && entry.sourceType !== 'recommend') continue;
      if (tab === 'library' && entry.sourceType !== 'library') continue;
      if (tab === 'custom') continue;
      items.push({ ...entry, _kind: entry.sourceType });
      seen.add(id);
    }

    $('#fav-desc').textContent = `共 ${stars.size} 条收藏 · ${custom.length} 条自建话术（保存在当前浏览器）`;

    if (!items.length) {
      $('#fav-cards').innerHTML = `
        <div class="empty-box">
          <strong>${tab === 'custom' ? '还没有自建话术' : '这里还没有收藏内容'}</strong>
          <p>在「聊天」推荐卡片或「话术库」里点一下爱心，就能收进这里随时复用。</p>
          <div class="empty-actions">
            <button type="button" class="primary" data-jump-view="chat">去聊天页试试</button>
            <button type="button" data-do="add">新增自建话术</button>
          </div>
        </div>`;
      return;
    }

    $('#fav-cards').innerHTML = items.map(x => renderLibraryCard(x, true)).join('');
  }

  // --- NAVIGATION & MODE SWITCHING ---
  function switchView(viewName) {
    ui.view = viewName;
    $$('.view-panel').forEach(p => { p.hidden = p.id !== `view-${viewName}`; });
    $$('[data-view]').forEach(btn => {
      const active = btn.dataset.view === viewName;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (viewName === 'library') renderLibrary();
    if (viewName === 'favorites') renderFavorites();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function switchMode(modeName) {
    if (ui.mode !== modeName) {
      // Spec: goal resets to auto when switching task
      prefs.goal = 'auto';
      renderPrefSummary();
      renderPrefDialog();
    }
    ui.mode = modeName;
    $$('.mode-btn').forEach(btn => {
      const active = btn.dataset.mode === modeName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    $$('.mode-panel').forEach(p => { p.hidden = p.id !== `panel-${modeName}`; });
  }

  // --- CARD ACTION DELEGATION ---
  function lookupItemById(id) {
    return custom.find(x => x.id === id) || catalogMap.get(id) || null;
  }

  function handleCardClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;

    if (btn.dataset.jumpView) {
      switchView(btn.dataset.jumpView);
      return;
    }
    if (btn.dataset.goLibrary !== undefined) {
      switchView('library');
      goLibraryCategory(0);
      $('#lib-q').value = btn.dataset.goLibrary;
      renderLibrary();
      return;
    }
    if (btn.dataset.pickTopic) {
      ui.reply.manualTopicId = btn.dataset.pickTopic;
      runReply(true);
      return;
    }
    if (btn.dataset.pickIntent) {
      ui.polish.manualIntentId = btn.dataset.pickIntent;
      runPolish(true);
      return;
    }
    if (btn.id === 'reply-more' && ui.reply.result?.status === 'matched') {
      const { batch, remaining } = takeNextBatch(ui.reply.result.options, ui.reply.seenIds, false);
      ui.reply.batch = batch;
      renderReplyBatch(ui.reply.result, batch, remaining);
      return;
    }
    if (btn.id === 'opener-more' && ui.opener.result?.status === 'matched') {
      const { batch, remaining } = takeNextBatch(ui.opener.result.options, ui.opener.seenIds, false);
      ui.opener.batch = batch;
      renderOpenerBatch(ui.opener.result, batch, remaining);
      return;
    }
    if (btn.id === 'polish-more' && ui.polish.result?.status === 'matched') {
      const { batch, remaining } = takeNextBatch(ui.polish.result.options, ui.polish.seenIds, false);
      ui.polish.batch = batch;
      renderPolishBatch(ui.polish.result, batch, remaining);
      return;
    }

    const doAct = btn.dataset.do;
    if (!doAct) return;

    if (doAct === 'back') { ui.library.randomID = null; renderLibrary(); return; }
    if (doAct === 'reset') { goLibraryCategory(0); return; }
    if (doAct === 'add') { openEditor(); return; }

    const card = btn.closest('article');
    if (!card) return;
    const item = lookupItemById(card.dataset.id);
    if (!item) return;

    if (doAct === 'copy') {
      copyText(item.indo);
    } else if (doAct === 'copy2') {
      copyText(item.nextid);
    } else if (doAct === 'next') {
      const follow = card.querySelector('.follow-box');
      if (!follow) return;
      follow.hidden = !follow.hidden;
      btn.setAttribute('aria-expanded', String(!follow.hidden));
      btn.innerHTML = follow.hidden ? `怎么接 ${icon('down')}` : `收起 ${icon('up')}`;
    } else if (doAct === 'star') {
      const on = !stars.has(item.id);
      if (on) stars.add(item.id);
      else stars.delete(item.id);
      saveUserData();
      // Sync star state across all visible cards with same ID
      $$(`article[data-id="${CSS.escape(item.id)}"] button[data-do="star"]`).forEach(b => {
        b.classList.toggle('saved', on);
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', on ? '取消收藏' : '收藏这条');
      });
      if (ui.view === 'favorites') renderFavorites();
      if (ui.view === 'library' && ui.library.favOnly && !on) renderLibrary();
      toast(!persist ? '临时模式，请及时备份' : on ? '已收藏' : '已取消收藏');
    } else if (doAct === 'edit') {
      openEditor(item);
    } else if (doAct === 'del') {
      if (confirm('删除这条自建话术？')) {
        custom = custom.filter(v => v.id !== item.id);
        stars.delete(item.id);
        saveUserData();
        renderLibrary();
        renderFavorites();
        toast('已删除');
      }
    }
  }

  // --- EDITOR & BACKUP ---
  function openEditor(x) {
    editingId = x?.id || null;
    const f = $('#edit');
    f.reset();
    $('#etitle').textContent = x ? '编辑话术' : '新增话术';
    $('#error').textContent = '';
    f.elements.namedItem('cat').value = x?.cat || (cats.includes(ui.library.category) ? ui.library.category : cats[0]);
    f.elements.namedItem('level').value = x?.level || $('#lib-level').value || '初识';
    for (const k of CUSTOM_FIELDS) f.elements.namedItem(k).value = x?.[k] || '';
    $('#edit details').open = Boolean(x?.when);
    $('#editor').showModal();
  }

  function openBackup() {
    $('#stats').textContent = `自建话术 ${custom.length} 组 · 收藏 ${stars.size} 条${persist ? '' : ' · 当前为临时模式'}`;
    $('#status').textContent = '';
    $('#manager').showModal();
  }

  function downloadJson(name, value) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    a.download = `${name}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  // --- WIRE EVENTS ---
  function bindEvents() {
    // Nav tabs
    $$('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Mode tabs
    $$('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => switchMode(btn.dataset.mode));
    });

    // Preference dialog open & options
    const openPrefs = () => { renderPrefDialog(); $('#pref-dialog').showModal(); };
    $('#open-prefs').addEventListener('click', openPrefs);
    $('#pref-summary-bar').addEventListener('click', openPrefs);

    $('#pref-dialog').addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.prefStage) {
        prefs.stage = Number(btn.dataset.prefStage);
        onPrefsChanged();
      } else if (btn.dataset.prefPers) {
        prefs.personality = btn.dataset.prefPers;
        onPrefsChanged();
      } else if (btn.dataset.prefGoal) {
        prefs.goal = btn.dataset.prefGoal;
        onPrefsChanged();
      }
    });

    // Reply mode controls
    $('#reply-submit').addEventListener('click', () => {
      ui.reply.manualTopicId = '';
      runReply(true);
    });
    $('#reply-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
        e.preventDefault();
        ui.reply.manualTopicId = '';
        runReply(true);
      }
    });
    $('#reply-clear').addEventListener('click', () => {
      $('#reply-input').value = '';
      ui.reply.manualTopicId = '';
      ui.reply.result = null;
      ui.reply.seenIds.clear();
      prefs.goal = 'auto';
      renderPrefSummary();
      renderPrefDialog();
      $('#reply-results').hidden = true;
      $('#reply-results').innerHTML = '';
      setReplyCompact(false);
      $('#reply-input').focus();
    });
    $('#reply-paste').addEventListener('click', async () => {
      if (!navigator.clipboard?.readText) {
        toast('当前浏览器不支持自动粘贴，请长按输入框或按 Ctrl/⌘ + V 粘贴');
        $('#reply-input').focus();
        return;
      }
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) {
          toast('剪贴板里还没有文字');
          return;
        }
        $('#reply-input').value = text.trim();
        ui.reply.manualTopicId = '';
        runReply(true);
      } catch {
        toast('未获得剪贴板权限，请手动粘贴到输入框');
        $('#reply-input').focus();
      }
    });
    $('#reply-samples').addEventListener('click', e => {
      const chip = e.target.closest('button.chip');
      if (!chip) return;
      $('#reply-input').value = chip.textContent;
      ui.reply.manualTopicId = '';
      runReply(true);
    });
    $('#reply-results').addEventListener('change', e => {
      if (e.target.id === 'reply-topic-switch' || e.target.id === 'reply-topic-fallback') {
        if (!e.target.value) return;
        ui.reply.manualTopicId = e.target.value;
        runReply(true);
      }
    });

    // Opener mode controls
    $('#opener-grid').addEventListener('click', e => {
      const card = e.target.closest('[data-opener-id]');
      if (!card) return;
      runOpener(card.dataset.openerId, true);
    });

    // Polish mode controls
    $('#polish-submit').addEventListener('click', () => {
      ui.polish.manualIntentId = '';
      runPolish(true);
    });
    $('#polish-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
        e.preventDefault();
        ui.polish.manualIntentId = '';
        runPolish(true);
      }
    });
    $('#polish-clear').addEventListener('click', () => {
      $('#polish-input').value = '';
      ui.polish.manualIntentId = '';
      ui.polish.result = null;
      ui.polish.seenIds.clear();
      prefs.goal = 'auto';
      renderPrefSummary();
      renderPrefDialog();
      $('#polish-results').hidden = true;
      $('#polish-results').innerHTML = '';
      setPolishCompact(false);
      $('#polish-input').focus();
    });
    $('#polish-samples').addEventListener('click', e => {
      const chip = e.target.closest('button.chip');
      if (!chip) return;
      $('#polish-input').value = chip.textContent;
      ui.polish.manualIntentId = '';
      runPolish(true);
    });
    $('#polish-results').addEventListener('change', e => {
      if (e.target.id === 'polish-intent-switch') {
        ui.polish.manualIntentId = e.target.value;
        runPolish(true);
      }
    });

    // Library controls
    $('#lib-nav').addEventListener('click', e => {
      const btn = e.target.closest('button[data-cat-idx]');
      if (btn) goLibraryCategory(Number(btn.dataset.catIdx));
    });
    $('#lib-mobile-cat').addEventListener('change', e => goLibraryCategory(Number(e.target.value)));
    $('#lib-q').addEventListener('input', () => { ui.library.randomID = null; renderLibrary(); });
    $('#lib-level').addEventListener('change', () => { ui.library.randomID = null; renderLibrary(); });
    $('#lib-nextonly').addEventListener('click', () => { ui.library.nextOnly = !ui.library.nextOnly; ui.library.randomID = null; renderLibrary(); });
    $('#lib-favonly').addEventListener('click', () => { ui.library.favOnly = !ui.library.favOnly; ui.library.randomID = null; renderLibrary(); });
    $('#lib-shuffle').addEventListener('click', () => {
      let a = getLibraryMatches();
      if (a.length > 1) a = a.filter(x => x.id !== ui.library.randomID);
      if (a.length) {
        ui.library.randomID = a[Math.floor(Math.random() * a.length)].id;
        renderLibrary();
      }
    });

    for (const word of ['开场', '久未联系', 'capek', 'iya', '下雨', '夜班']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = word;
      b.addEventListener('click', () => {
        goLibraryCategory(0);
        $('#lib-q').value = word;
        renderLibrary();
      });
      $('#lib-hot').append(b);
    }

    // Favorites filter pills
    $$('[data-fav-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.favorites.tab = btn.dataset.favTab;
        renderFavorites();
      });
    });

    // Global card click delegation
    $('.app-main').addEventListener('click', handleCardClick);

    // Editor & Backup buttons
    $('#lib-add').addEventListener('click', () => openEditor());
    $('#fav-add').addEventListener('click', () => openEditor());
    $('#lib-backup').addEventListener('click', openBackup);
    $('#fav-backup').addEventListener('click', openBackup);

    $$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

    $('#edit').addEventListener('submit', e => {
      e.preventDefault();
      const item = { id: editingId || 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2) };
      for (const [k, v] of new FormData(e.target)) item[k] = String(v).trim();
      if (!isValidCustom(item)) {
        $('#error').textContent = '请填写场景标题和双语正文。下一句的三项请一起填完，或全部留空。';
        return;
      }
      if (editingId) custom = custom.map(x => x.id === editingId ? item : x);
      else custom.unshift(item);
      saveUserData();
      $('#editor').close();
      renderLibrary();
      renderFavorites();
      toast(persist ? '已保存到自建话术' : '临时模式，请及时导出备份');
    });

    $('#export').addEventListener('click', () => downloadJson('聊两句-个人备份', buildBackup()));
    $('#all').addEventListener('click', () => downloadJson('聊两句-完整数据', { ...buildBackup(), base: basePhrases }));
    $('#import').addEventListener('click', () => $('#file').click());
    $('#file').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        mergeBackup(JSON.parse(await file.text()));
        saveUserData();
        $('#manager').close();
        renderLibrary();
        renderFavorites();
        toast(persist ? '合并成功' : '仅临时合并，请及时备份');
      } catch {
        $('#status').textContent = '无法识别，请选择本聊天工具导出的 JSON。';
      }
      e.target.value = '';
    });
  }

  async function init() {
    hydrateIcons();
    loadPrefs();
    renderPrefSummary();
    bindEvents();

    try {
      const [phrasesRes, topicsRes, openersRes, polishRes] = await Promise.all([
        fetch('./data/chat-phrases.json'),
        fetch('./data/reply-topics.json'),
        fetch('./data/openers.json'),
        fetch('./data/polish-templates.json')
      ]);

      if (!phrasesRes.ok) throw new Error('chat-phrases fetch failed');
      const doc = await phrasesRes.json();
      if (doc.schemaVersion !== 1 || !Array.isArray(doc.phrases) || !Array.isArray(doc.categories)) {
        throw new Error('unsupported phrase schema');
      }

      cats = doc.categories;
      menu = ['全部话术', '我的新增', ...cats];
      $('#lib-mobile-cat').innerHTML = menu.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join('');
      $('#edit [name=cat]').innerHTML = cats.map(s => `<option>${esc(s)}</option>`).join('');

      basePhrases = doc.phrases.map(p => ({
        id: p.id,
        cat: p.category,
        title: p.situation,
        level: p.relationship,
        zh: p.text.zh,
        indo: p.text.id,
        when: p.followUp?.expectedReply || '',
        nextzh: p.followUp?.text?.zh || '',
        nextid: p.followUp?.text?.id || ''
      }));
      phraseMap = new Map(basePhrases.map(p => [p.id, p]));

      if (topicsRes.ok) replyTopics = await topicsRes.json();
      if (openersRes.ok) openersData = await openersRes.json();
      if (polishRes.ok) polishData = await polishRes.json();

      buildCatalog();
      renderOpenerGrid();

      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) mergeBackup(JSON.parse(stored));
        localStorage.setItem(STORAGE_KEY + 'check', '1');
        localStorage.removeItem(STORAGE_KEY + 'check');
      } catch {
        persist = false;
      }

      renderLibrary();
      renderFavorites();
    } catch (err) {
      console.error(err);
      $('#reply-results').hidden = false;
      $('#reply-results').innerHTML = `
        <div class="fallback-box">
          <h3>数据暂时没能加载</h3>
          <p>请通过网页服务器访问本页面，或检查网络后刷新重试。</p>
          <button type="button" class="primary" onclick="location.reload()">重新加载</button>
        </div>`;
    }
  }

  init();
})();
