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

  const CUSTOM_FIELDS = ['title', 'zh', 'indo', 'when', 'nextid', 'nextzh'];
  const PAGE_SIZE = 24;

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
    refresh: 'M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5',
    like: 'M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3m7-2V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14Z',
    dislike: 'M17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17m-7 2v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10Z'
  };

  const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[n] || PATHS.chat}"/></svg>`;

  const BADGE_CLASS = {
    purple: 'tone-purple',
    orange: 'tone-orange',
    coral: 'tone-orange',
    rose: 'tone-rose',
    green: 'tone-green'
  };

  // Runtime state
  let engine = null;
  let offlineRouter = null;
  let feedbackStore = null;
  let settings = {};
  let storageKey = 'liaoliangju-id-v1';
  let prefsKey = 'liaoliangju-prefs-v1';
  let lastCatKey = 'liaoliangju-last-cat-v1';
  let cats = [];
  let catById = new Map();
  let catByLabel = new Map();
  let basePhrases = [];
  let replyTopics = [];
  let openersData = { scenarios: [] };
  let polishData = { intents: [] };
  let catalogMap = new Map();

  let custom = [];
  let stars = new Set();
  let persist = true;
  let editingId = null;
  let toastTimer = null;
  let isComposingReply = false;
  let isComposingPolish = false;

  const prefs = {
    stage: 1,
    personality: 'unknown',
    goal: 'auto'
  };

  const ui = {
    view: 'chat',
    mode: 'reply',
    reply: { manualTopicId: '', result: null, seenIds: new Set(), batch: [] },
    opener: { scenarioId: '', result: null, seenIds: new Set(), batch: [] },
    polish: { manualIntentId: '', result: null, seenIds: new Set(), batch: [] },
    library: { categoryId: '', favOnly: false, nextOnly: false, randomID: null, visibleLimit: PAGE_SIZE },
    favorites: { tab: 'all' }
  };

  const t = (key, fallback = '') => settings.ui?.[key] ?? fallback;

  function getSafeDataDir() {
    const params = new URLSearchParams(window.location.search);
    const customDir = params.get('dataDir');
    if (customDir && /^[a-zA-Z0-9_./-]+$/.test(customDir) && !customDir.includes('..') && !customDir.startsWith('/')) {
      return './' + customDir.replace(/^\.\/+/, '').replace(/\/+$/, '');
    }
    return './data';
  }

  function hydrateIcons() {
    $$('.nav-icon[data-icon]').forEach(el => {
      el.innerHTML = icon(el.dataset.icon);
    });
  }

  function applySettingsToDom() {
    if (settings.uiLang) document.documentElement.lang = settings.uiLang;
    if (settings.brand?.title) document.title = settings.brand.title;

    const brandName = $('.brand > span:not(.brand-sub)');
    if (brandName && settings.brand?.name) brandName.textContent = settings.brand.name;
    const brandSub = $('.brand-sub');
    if (brandSub) {
      if (settings.brand?.sub) { brandSub.textContent = settings.brand.sub; brandSub.hidden = false; }
      else brandSub.hidden = true;
    }

    $$('[data-i18n]').forEach(el => {
      const val = t(el.dataset.i18n);
      if (val) el.textContent = val;
    });
    $$('[data-i18n-placeholder]').forEach(el => {
      const val = t(el.dataset.i18nPlaceholder);
      if (val) el.placeholder = val;
    });

    // Inline preference dropdowns (<= 2 clicks, immediate effect)
    $('#inline-stage').innerHTML = (settings.stages || []).map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
    $('#inline-personality').innerHTML = (settings.personalities || []).map(p => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('');
    $('#inline-goal').innerHTML = (settings.goals || []).map(g => `<option value="${esc(g.id)}">${esc(g.label)}</option>`).join('');

    // Max 4 samples per spec
    if (Array.isArray(settings.samples?.reply)) {
      $('#reply-samples').innerHTML = settings.samples.reply.slice(0, 4)
        .map(s => `<button type="button" class="chip">${esc(s)}</button>`).join('');
    }
    if (Array.isArray(settings.samples?.polish)) {
      $('#polish-samples').innerHTML = settings.samples.polish.slice(0, 4)
        .map(s => `<button type="button" class="chip">${esc(s)}</button>`).join('');
    }

    const stages = settings.stages || [];
    $('#lib-level').innerHTML = `<option value="">${esc(t('libraryAllLevels', '全部关系'))}</option>` +
      stages.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
    $('#edit [name=level]').innerHTML = stages.map(s =>
      `<option value="${esc(s.legacyLabel || s.label)}">${esc(s.label)}</option>`
    ).join('');

    const isMono = settings.displayMode === 'monolingual';
    const zhWrap = $('#edit-zh-wrap');
    const nextZhWrap = $('#edit-nextzh-wrap');
    if (zhWrap) {
      zhWrap.hidden = isMono;
      const zhInput = zhWrap.querySelector('textarea');
      if (zhInput) zhInput.required = !isMono;
    }
    if (nextZhWrap) nextZhWrap.hidden = isMono;

    const hotBar = $('#lib-hot');
    hotBar.innerHTML = `<span>${esc(t('libraryHotLabel', '常用'))}</span>`;
    for (const word of (settings.hotTags || [])) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = word;
      b.addEventListener('click', () => {
        goLibraryCategory('');
        $('#lib-q').value = word;
        renderLibrary();
      });
      hotBar.append(b);
    }
  }

  function syncPrefControls() {
    if ($('#inline-stage')) $('#inline-stage').value = String(prefs.stage);
    if ($('#inline-personality')) $('#inline-personality').value = prefs.personality;
    if ($('#inline-goal')) $('#inline-goal').value = prefs.goal;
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
      toast(t('copiedToast', '已复制'));
      return true;
    } catch {}
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    if (ok) {
      toast(t('copiedToast', '已复制'));
      return true;
    }
    $('#manual textarea').value = text;
    $('#manual').showModal();
    $('#manual textarea').select();
    return false;
  }

  function resolveCategoryId(catOrId) {
    if (!catOrId) return cats[0]?.id || '';
    if (catById.has(catOrId)) return catOrId;
    if (catByLabel.has(catOrId)) return catByLabel.get(catOrId).id;
    return cats[0]?.id || '';
  }

  function migrateCustomItem(x) {
    if (!x || typeof x !== 'object') return x;
    const catId = resolveCategoryId(x.categoryId || x.cat);
    const catObj = catById.get(catId);
    const primary = x.primary ?? x.indo ?? '';
    const secondary = settings.displayMode === 'monolingual' ? '' : (x.secondary ?? x.zh ?? '');
    return {
      ...x,
      categoryId: catId,
      cat: catObj ? catObj.label : (x.cat || ''),
      primary,
      secondary,
      indo: primary,
      zh: secondary,
      nextPrimary: x.nextPrimary ?? x.nextid ?? '',
      nextSecondary: settings.displayMode === 'monolingual' ? '' : (x.nextSecondary ?? x.nextzh ?? '')
    };
  }

  function isValidCustom(x) {
    const isMono = settings.displayMode === 'monolingual';
    const hasPrimary = typeof (x?.primary ?? x?.indo) === 'string' && String(x.primary ?? x.indo).trim().length > 0;
    const hasSecondary = isMono || (typeof (x?.secondary ?? x?.zh) === 'string' && String(x.secondary ?? x.zh).trim().length > 0);
    return Boolean(
      x &&
      typeof x.id === 'string' &&
      /^u[a-z0-9-]{5,80}$/.test(x.id) &&
      typeof x.title === 'string' && x.title.trim() &&
      hasPrimary && hasSecondary
    );
  }

  function getKnownIds() {
    const ids = new Set(catalogMap.keys());
    for (const c of custom) ids.add(c.id);
    return ids;
  }

  function mergeBackup(obj) {
    const migratedCustom = Array.isArray(obj?.custom) ? obj.custom.map(migrateCustomItem) : null;
    if (!obj || (obj.format !== storageKey && obj.format !== 'liaoliangju-id-v1') || !migratedCustom || !migratedCustom.every(isValidCustom) || !Array.isArray(obj.stars)) {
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
    return { format: storageKey, custom, stars: [...stars] };
  }

  function saveUserData() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(buildBackup()));
      persist = true;
    } catch {
      persist = false;
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(prefsKey);
      if (raw) {
        const saved = JSON.parse(raw);
        if ((settings.stages || []).some(s => s.id === saved.stage)) prefs.stage = saved.stage;
        if ((settings.personalities || []).some(p => p.id === saved.personality)) prefs.personality = saved.personality;
      }
      const savedCat = localStorage.getItem(lastCatKey);
      if (savedCat && (savedCat === '__custom__' || savedCat === '__fav__' || catById.has(savedCat))) {
        ui.library.categoryId = savedCat;
      }
    } catch {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(prefsKey, JSON.stringify({
        stage: prefs.stage,
        personality: prefs.personality
      }));
    } catch {}
  }

  function renderPrefDialog() {
    $('#pref-stage-group').innerHTML = (settings.stages || []).map(s =>
      `<button type="button" class="pref-opt ${prefs.stage === s.id ? 'selected' : ''}" data-pref-stage="${s.id}">${esc(s.label)}</button>`
    ).join('');
    $('#pref-personality-group').innerHTML = (settings.personalities || []).map(p =>
      `<button type="button" class="pref-opt ${prefs.personality === p.id ? 'selected' : ''}" data-pref-pers="${esc(p.id)}">${esc(p.label)}</button>`
    ).join('');
    $('#pref-goal-group').innerHTML = (settings.goals || []).map(g =>
      `<button type="button" class="pref-opt ${prefs.goal === g.id ? 'selected' : ''}" data-pref-goal="${esc(g.id)}">${esc(g.label)}</button>`
    ).join('');
  }

  function onPrefsChanged() {
    savePrefs();
    syncPrefControls();
    renderPrefDialog();
    if (ui.mode === 'reply' && ui.reply.result && ui.reply.result.status === 'matched') {
      runReply(true);
    } else if (ui.mode === 'opener' && ui.opener.scenarioId) {
      runOpener(ui.opener.scenarioId, true);
    } else if (ui.mode === 'polish' && ui.polish.result && ui.polish.result.status === 'matched') {
      runPolish(true);
    }
  }

  function buildCatalog() {
    catalogMap = new Map();
    for (const p of basePhrases) {
      catalogMap.set(p.id, { ...p, sourceType: 'library', sourceLabel: p.cat });
    }
    const addInline = (list, prefixLabel) => {
      for (const item of list) {
        if (!item.ref && item.optionId) {
          const contentType = item.contentType || 'reply';
          const tf = contentType === 'reply' ? M.resolveTextFields(item, settings) : { primary: '', secondary: '' };
          const fu = item.followUp ? M.resolveTextFields(item.followUp, settings) : { primary: '', secondary: '' };
          let adviceText = item.adviceText || '';
          if (!adviceText && item.advice && typeof item.advice === 'object') {
            const uiLang = settings?.uiLang || 'zh-CN';
            const shortLang = uiLang.split('-')[0];
            adviceText = item.advice[uiLang] || item.advice[shortLang] || item.advice.default || '';
          }
          catalogMap.set(item.optionId, {
            id: item.optionId,
            sourceType: 'recommend',
            sourceLabel: prefixLabel,
            direction: item.direction || 'natural',
            contentType,
            adviceText,
            title: prefixLabel,
            primary: tf.primary,
            secondary: tf.secondary,
            indo: tf.primary,
            zh: tf.secondary,
            when: item.followUp?.expectedReply || '',
            nextPrimary: fu.primary,
            nextSecondary: fu.secondary
          });
        }
      }
    };
    for (const tp of replyTopics) addInline(tp.options || [], `${t('modeReply', '帮我回复')} · ${tp.name}`);
    for (const sc of (openersData.scenarios || [])) addInline(sc.options || [], `${t('modeOpener', '帮我开场')} · ${sc.label}`);
    for (const it of (polishData.intents || [])) addInline(it.options || [], `${t('modePolish', '帮我润色')} · ${it.label}`);
  }

  function getDirectionBadge(dirKey) {
    const info = settings.directions?.[dirKey] || settings.directions?.natural || { label: dirKey || '自然一点', badge: 'purple' };
    return {
      label: info.label,
      cls: BADGE_CLASS[info.badge] || 'tone-purple'
    };
  }

  function renderRecommendationCard(item) {
    const isAdvice = item.contentType === 'advice' || item.contentType === 'noReply';
    const isNoReply = item.contentType === 'noReply';
    if (isAdvice) {
      const badgeLabel = isNoReply
        ? t('noReplyBadge', '建议停止回复')
        : t('adviceBadge', '系统建议 · 仅供阅读');
      const hint = t('noReplyHint', '此条为处理建议，不作为发送内容。');
      return `
      <article class="phrase-card card-advice ${isNoReply ? 'card-noreply' : ''}" data-id="${esc(item.id)}" data-content-type="${esc(item.contentType)}">
        <div class="card-top">
          <div class="card-meta">
            <span class="tone-tag tone-green">${esc(badgeLabel)}</span>
          </div>
        </div>
        <div class="card-advice-text">${esc(item.adviceText || '')}</div>
        <div class="card-foot">
          <div class="card-foot-left">
            <span class="advice-hint">${esc(hint)}</span>
          </div>
        </div>
      </article>`;
    }

    const liked = stars.has(item.id);
    const dir = getDirectionBadge(item.displayDirection || item.direction);
    const langAttr = settings.primaryLangTag ? ` lang="${esc(settings.primaryLangTag)}"` : '';
    const showSecondary = Boolean(item.secondary) && settings.displayMode !== 'monolingual';

    return `
      <article class="phrase-card" data-id="${esc(item.id)}" data-content-type="reply">
        <div class="card-top">
          <div class="card-meta">
            <span class="tone-tag ${dir.cls}">${esc(dir.label)}</span>
          </div>
          <div class="card-foot-right">
            <button type="button" class="icon-btn vote-btn" data-do="like" aria-label="${esc(t('voteLike', '喜欢这条'))}" title="${esc(t('voteLike', '喜欢这条'))}">${icon('like')}</button>
            <button type="button" class="icon-btn vote-btn" data-do="dislike" aria-label="${esc(t('voteDislike', '觉得不合适'))}" title="${esc(t('voteDislike', '觉得不合适'))}">${icon('dislike')}</button>
            <button type="button" class="icon-btn ${liked ? 'saved' : ''}" data-do="star" aria-label="${esc(liked ? t('starRemove', '取消收藏') : t('starAdd', '收藏这条'))}" aria-pressed="${liked}">${icon('star')}</button>
          </div>
        </div>
        <div class="card-id"${langAttr}>${esc(item.primary)}</div>
        ${showSecondary ? `<p class="card-zh">${esc(item.secondary)}</p>` : ''}
        <div class="card-foot">
          <div class="card-foot-left">
            ${item.when ? `<button type="button" class="next-btn" aria-expanded="false" data-do="next">${esc(t('followToggleOpen', '怎么接'))} ${icon('down')}</button>` : ''}
          </div>
          <div class="card-foot-right">
            <button type="button" class="copy-btn" data-do="copy">${icon('copy')}${esc(t('copyButton', '复制'))}</button>
          </div>
        </div>
        ${item.when ? `
          <div class="follow-box" hidden>
            <div class="follow-label">${esc(t('followPrefix', '对方可能回应：'))}${esc(item.when)}</div>
            <div class="card-id"${langAttr}>${esc(item.nextPrimary)}</div>
            ${showSecondary && item.nextSecondary ? `<p class="card-zh">${esc(item.nextSecondary)}</p>` : ''}
            <button type="button" class="copy-btn" data-do="copy2">${icon('copy')}${esc(t('copyNextButton', '复制下一句'))}</button>
          </div>` : ''}
      </article>`;
  }

  function formatMoreText(remaining) {
    const pre = t('moreRemainingPrefix', '');
    const suf = t('moreRemainingSuffix', ' more');
    return `${t('moreBatch', '换一组')} (${pre}${remaining}${suf})`;
  }

  // --- MODE 1: REPLY ---
  function updateReplySampleVisibility() {
    const hasInput = $('#reply-input').value.trim().length > 0;
    $('#reply-samples-box').hidden = hasInput;
  }

  function runReply(resetSeen = true) {
    if (!engine) return;
    const raw = $('#reply-input').value;
    updateReplySampleVisibility();
    const prev = $('#reply-prev-input')?.value.trim() || '';
    const res = offlineRouter
      ? offlineRouter.route(engine, raw, prefs, ui.reply.manualTopicId, prev)
      : engine.matchReply(raw, prefs, ui.reply.manualTopicId, { prevMessage: prev });
    ui.reply.result = res;
    const box = $('#reply-results');

    if (res.status === 'empty') {
      box.hidden = true;
      box.innerHTML = '';
      $('#reply-hero').hidden = false;
      return;
    }

    $('#reply-hero').hidden = true;
    box.hidden = false;

    if (res.status === 'ambiguous') {
      box.innerHTML = `
        <div class="fallback-box">
          <h3>${esc(t('ambiguousTitle', '信息还不够明确，请先选一个贴近的上文'))}</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${res.suggestions.map(tp => `<button type="button" class="chip" data-pick-topic="${esc(tp.id)}">${esc(tp.name)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <select class="inline-select" id="reply-topic-fallback" aria-label="Select topic">
              <option value="">${esc(t('selectOtherTopic', '或选择其他情境…'))}</option>
              ${replyTopics.map(tp => `<option value="${esc(tp.id)}">${esc(tp.name)}</option>`).join('')}
            </select>
            <button type="button" data-go-library="${esc(raw.trim())}">${esc(t('goLibrarySearch', '去话术库搜索'))}</button>
          </div>
        </div>`;
      return;
    }

    if (res.status === 'unmatched') {
      const quickTopics = replyTopics.slice(0, 8);
      box.innerHTML = `
        <div class="fallback-box">
          <h3>${esc(res.negated ? t('negatedTitle', '检测到否定表达，暂不按相反情绪推荐') : t('unmatchedTitle', '暂时没找到直接匹配的情境'))}</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${quickTopics.map(tp => `<button type="button" class="chip" data-pick-topic="${esc(tp.id)}">${esc(tp.name)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <select class="inline-select" id="reply-topic-fallback" aria-label="Select all topics">
              <option value="">${esc(t('viewAllTopicsPrefix', '查看全部 '))}${replyTopics.length}${esc(t('viewAllTopicsSuffix', ' 个情境…'))}</option>
              ${replyTopics.map(tp => `<option value="${esc(tp.id)}">${esc(tp.name)}</option>`).join('')}
            </select>
            <button type="button" data-go-library="${esc(raw.trim())}">${esc(t('goLibrarySearch', '去话术库搜索'))}</button>
          </div>
        </div>`;
      return;
    }

    if (resetSeen) ui.reply.seenIds.clear();
    const { batch, remaining } = engine.selectDiverseBatch(res.options, ui.reply.seenIds, prefs, {
      isSensitive: res.safety,
      isBoundary: res.isBoundary,
      target: res.targetSweetSpot,
      sceneType: res.topic.sceneType,
      rotation: feedbackStore ? feedbackStore.getRotationState() : null
    });
    if (feedbackStore) feedbackStore.recordShown(batch, res.topic.id);
    ui.reply.batch = batch;
    renderReplyBatch(res, batch, remaining);
  }

  function renderReplyBatch(res, batch, remaining) {
    const box = $('#reply-results');
    const safetyTip = res.safety ? t('safetyTip', '') : (res.confidence === 'low' ? t('lowConfidenceTip', '') : '');
    const topicOptionsHtml = replyTopics.map(tp =>
      `<option value="${esc(tp.id)}" ${tp.id === res.topic.id ? 'selected' : ''}>${esc(tp.name)}</option>`
    ).join('');

    box.innerHTML = `
      <div class="result-status ${res.safety ? 'safety' : ''}">
        <div>${esc(res.manual ? t('matchedManualPrefix', '已选情境：') : t('matchedAutoPrefix', '识别情境：'))}<strong>${esc(res.topic.name)}</strong>${esc(safetyTip)}</div>
        <div class="status-controls">
          <select class="inline-select" id="reply-topic-switch" aria-label="Switch topic">${topicOptionsHtml}</select>
        </div>
      </div>
      ${batch.length ? `<div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>` : `
        <div class="fallback-box">
          <h3>${esc(t('batchExhausted', '已看完，换个方向试试'))}</h3>
        </div>`}
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="reply-more">${icon('refresh')}${esc(formatMoreText(remaining))}</button>`
          : (res.options.length > 0 ? `<span class="batch-hint">${esc(t('batchExhausted', '已看完，换个方向试试'))}</span>` : '')}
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
    if (!engine) return;
    ui.opener.scenarioId = scenarioId;
    renderOpenerGrid();
    const res = engine.getOpeners(scenarioId, prefs);
    ui.opener.result = res;
    $('#opener-hero').hidden = true;
    const box = $('#opener-results');
    box.hidden = false;

    if (resetSeen) ui.opener.seenIds.clear();
    const { batch, remaining } = engine.selectDiverseBatch(res.options, ui.opener.seenIds, prefs, {
      isSensitive: res.safety,
      isBoundary: res.isBoundary,
      target: res.targetSweetSpot,
      sceneType: res.scenario?.sceneType || 'daily',
      rotation: feedbackStore ? feedbackStore.getRotationState() : null
    });
    if (feedbackStore) feedbackStore.recordShown(batch, scenarioId, 'opener');
    ui.opener.batch = batch;
    renderOpenerBatch(res, batch, remaining);
  }

  function renderOpenerBatch(res, batch, remaining) {
    const box = $('#opener-results');
    box.innerHTML = `
      <div class="result-status">
        <div>${esc(t('openerStatusPrefix', '开场场景：'))}<strong>${esc(res.scenario?.label || '')}</strong></div>
        <span class="batch-hint">${esc(t('openerStatusHint', ''))}</span>
      </div>
      <div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="opener-more">${icon('refresh')}${esc(formatMoreText(remaining))}</button>`
          : `<span class="batch-hint">${esc(t('batchExhausted', '已看完，换个方向试试'))}</span>`}
      </div>`;
  }

  // --- MODE 3: POLISH ---
  function updatePolishSampleVisibility() {
    const hasInput = $('#polish-input').value.trim().length > 0;
    $('#polish-samples-box').hidden = hasInput;
  }

  function runPolish(resetSeen = true) {
    if (!engine) return;
    const raw = $('#polish-input').value;
    updatePolishSampleVisibility();
    const res = engine.matchPolish(raw, prefs, ui.polish.manualIntentId);
    ui.polish.result = res;
    const box = $('#polish-results');

    if (res.status === 'empty') {
      box.hidden = true;
      box.innerHTML = '';
      $('#polish-hero').hidden = false;
      return;
    }

    $('#polish-hero').hidden = true;
    box.hidden = false;

    if (res.status === 'unmatched') {
      box.innerHTML = `
        <div class="fallback-box">
          <h3>${esc(t('polishUnmatchedTitle', '暂时没找到贴切说法'))}</h3>
          <p>${esc(res.reason)}</p>
          <div class="chip-list">
            ${(res.suggestedIntents || []).slice(0, 12).map(it => `<button type="button" class="chip" data-pick-intent="${esc(it.id)}">${esc(it.label)}</button>`).join('')}
          </div>
          <div class="fallback-actions">
            <button type="button" data-go-library="${esc(raw.trim())}">${esc(t('goLibrarySearch', '去话术库搜索'))}</button>
          </div>
        </div>`;
      return;
    }

    if (resetSeen) ui.polish.seenIds.clear();
    const { batch, remaining } = engine.selectDiverseBatch(res.options, ui.polish.seenIds, prefs, {
      isSensitive: res.safety,
      isBoundary: res.isBoundary,
      target: res.targetSweetSpot,
      sceneType: res.intent?.sceneType || 'daily',
      rotation: feedbackStore ? feedbackStore.getRotationState() : null
    });
    if (feedbackStore) feedbackStore.recordShown(batch, res.intent?.id, 'polish');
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
        <div>${esc(t('polishMatchedPrefix', '原意匹配：'))}<strong>${esc(res.intent.label)}</strong>${esc(t('polishMatchedSuffix', ''))}</div>
        <div class="status-controls">
          <select class="inline-select" id="polish-intent-switch" aria-label="Switch intent">${intentOptionsHtml}</select>
        </div>
      </div>
      <div class="rec-list">${batch.map(renderRecommendationCard).join('')}</div>
      <div class="batch-bar">
        ${remaining > 0
          ? `<button type="button" class="batch-btn" id="polish-more">${icon('refresh')}${esc(formatMoreText(remaining))}</button>`
          : `<span class="batch-hint">${esc(t('batchExhausted', '已看完，换个方向试试'))}</span>`}
      </div>`;
  }

  // --- VIEW 2: LIBRARY (Collapsible 6-Group Sidebar + Progressive Pagination) ---
  function allLibraryPhrases() {
    return [...custom, ...basePhrases];
  }

  function getLibraryMatches() {
    const normFn = engine ? engine.normalizeBase : (s => String(s || '').toLowerCase());
    const terms = normFn($('#lib-q').value.trim()).split(/\s+/).filter(Boolean);
    const stageVal = $('#lib-level').value ? Number($('#lib-level').value) : 0;
    const { categoryId, favOnly, nextOnly } = ui.library;

    return allLibraryPhrases().filter(x => {
      const wantFav = favOnly || categoryId === '__fav__';
      if ((wantFav && !stars.has(x.id)) ||
          (nextOnly && !x.when) ||
          (categoryId && categoryId !== '__fav__' && (categoryId === '__custom__' ? !String(x.id).startsWith('u') : categoryId !== x.categoryId)) ||
          (stageVal && (x.stageMin || 1) !== stageVal)) {
        return false;
      }
      if (!terms.length) return true;
      const hay = x._searchBlob || normFn([x.cat, x.title, x.primary, x.secondary, x.when, x.nextPrimary, x.nextSecondary].join(' '));
      return terms.every(tm => hay.includes(tm));
    });
  }

  function renderLibraryCard(x, showOwnActions = true) {
    const own = String(x.id).startsWith('u');
    const liked = stars.has(x.id);
    const catIdx = cats.findIndex(c => c.id === x.categoryId);
    const tagTone = ['tone-purple', 'tone-green', 'tone-orange', 'tone-rose'][catIdx >= 0 ? catIdx % 4 : 0];
    const stageObj = (settings.stages || []).find(s => s.id === (x.stageMin || 1));
    const stageLabel = stageObj ? stageObj.label : (x.levelLabel || '');
    const langAttr = settings.primaryLangTag ? ` lang="${esc(settings.primaryLangTag)}"` : '';
    const showSecondary = Boolean(x.secondary) && settings.displayMode !== 'monolingual';

    return `
      <article class="phrase-card" data-id="${esc(x.id)}">
        <div class="card-top">
          <div class="card-meta">
            <span class="tone-tag ${tagTone}">${esc(x.cat || x.sourceLabel || '')}</span>
            <span>${esc(stageLabel)}${own ? ' · ' + esc(t('ownBadge', '自建')) : ''}</span>
          </div>
          <div class="card-foot-right">
            ${own && showOwnActions ? `<button type="button" class="icon-btn" data-do="edit">${esc(t('editLabel', '编辑'))}</button><button type="button" class="icon-btn danger-btn" data-do="del">${esc(t('deleteLabel', '删除'))}</button>` : ''}
            <button type="button" class="icon-btn ${liked ? 'saved' : ''}" data-do="star" aria-label="${esc(liked ? t('starRemove', '取消收藏') : t('starAdd', '收藏这条'))}" aria-pressed="${liked}">${icon('star')}</button>
          </div>
        </div>
        ${x.title ? `<div class="card-situation">${esc(x.title)}</div>` : ''}
        <div class="card-id"${langAttr}>${esc(x.primary)}</div>
        ${showSecondary ? `<p class="card-zh">${esc(x.secondary)}</p>` : ''}
        <div class="card-foot">
          <div class="card-foot-left">
            ${x.when ? `<button type="button" class="next-btn" aria-expanded="false" data-do="next">${esc(t('followToggleOpen', '怎么接'))} ${icon('down')}</button>` : ''}
          </div>
          <div class="card-foot-right">
            <button type="button" class="copy-btn" data-do="copy">${icon('copy')}${esc(t('copyButton', '复制'))}</button>
          </div>
        </div>
        ${x.when ? `
          <div class="follow-box" hidden>
            <div class="follow-label">${esc(x.when)}</div>
            <div class="card-id"${langAttr}>${esc(x.nextPrimary)}</div>
            ${showSecondary && x.nextSecondary ? `<p class="card-zh">${esc(x.nextSecondary)}</p>` : ''}
            <button type="button" class="copy-btn" data-do="copy2">${icon('copy')}${esc(t('copyNextButton', '复制下一句'))}</button>
          </div>` : ''}
      </article>`;
  }

  function renderLibrary() {
    const list = allLibraryPhrases();
    const activeCatId = ui.library.categoryId;
    const countByCat = new Map();
    for (const x of list) countByCat.set(x.categoryId, (countByCat.get(x.categoryId) || 0) + 1);
    const favCount = list.filter(x => stars.has(x.id)).length;

    const topNav = [
      { id: '', label: t('libraryAll', '全部话术'), icon: 'grid', count: list.length },
      { id: '__custom__', label: t('libraryCustom', '我的新增'), icon: 'book', count: custom.length },
      { id: '__fav__', label: t('libraryFavorites', '我的收藏'), icon: 'star', count: favCount }
    ];

    const groups = (settings.categoryGroups || []).length
      ? settings.categoryGroups
      : [{ id: 'all_cats', label: t('libraryScenesCaption', '聊天场景'), categoryIds: cats.map(c => c.id) }];

    let asideHtml = topNav.map(item =>
      `<button type="button" data-cat-id="${esc(item.id)}" class="${activeCatId === item.id ? 'selected' : ''}">${icon(item.icon)}${esc(item.label)}<small>${item.count}</small></button>`
    ).join('');

    const groupedCatIds = new Set();
    for (const g of groups) {
      const groupCats = (g.categoryIds || []).map(id => catById.get(id)).filter(Boolean);
      if (!groupCats.length) continue;
      for (const c of groupCats) groupedCatIds.add(c.id);
      const hasActive = groupCats.some(c => c.id === activeCatId);
      const isOpen = hasActive || g.id === groups[0].id;
      asideHtml += `
        <details class="aside-group" ${isOpen ? 'open' : ''}>
          <summary>${esc(g.label)}</summary>
          <div class="aside-group-items">
            ${groupCats.map(c => `<button type="button" data-cat-id="${esc(c.id)}" class="${activeCatId === c.id ? 'selected' : ''}">${icon(c.icon || 'chat')}${esc(c.label)}<small>${countByCat.get(c.id) || 0}</small></button>`).join('')}
          </div>
        </details>`;
    }
    // Any ungrouped categories
    const leftover = cats.filter(c => !groupedCatIds.has(c.id));
    if (leftover.length) {
      asideHtml += `<div class="aside-group-items">${leftover.map(c => `<button type="button" data-cat-id="${esc(c.id)}" class="${activeCatId === c.id ? 'selected' : ''}">${icon(c.icon || 'chat')}${esc(c.label)}<small>${countByCat.get(c.id) || 0}</small></button>`).join('')}</div>`;
    }
    $('#lib-nav').innerHTML = asideHtml;

    $('#lib-mobile-cat').value = activeCatId;
    const activeLabel = topNav.find(n => n.id === activeCatId)?.label || catById.get(activeCatId)?.label || t('libraryAll', '全部话术');
    $('#lib-heading').textContent = activeLabel;

    const statsTpl = t('libraryStatsTpl', '{cats}个分类 · {phrases}条话术 · {custom}条个人新增');
    $('#lib-desc').textContent = persist
      ? statsTpl.replace('{cats}', String(cats.length)).replace('{phrases}', String(basePhrases.length)).replace('{custom}', String(custom.length))
      : t('tempModeToast', '临时模式');

    $('#lib-nextonly').classList.toggle('selected', ui.library.nextOnly);
    $('#lib-nextonly').setAttribute('aria-pressed', String(ui.library.nextOnly));
    $('#lib-favonly').classList.toggle('selected', ui.library.favOnly);
    $('#lib-favonly').setAttribute('aria-pressed', String(ui.library.favOnly));

    const found = getLibraryMatches();
    if (!found.some(x => x.id === ui.library.randomID)) ui.library.randomID = null;

    $('#lib-count').textContent = `${found.length}${t('libraryCountSuffix', ' 组')}`;
    $('#lib-shuffle').disabled = !found.length;
    $('#lib-shuffle').innerHTML = `${icon('dice')}${esc(ui.library.randomID ? t('libraryShuffleNext', '换一句') : t('libraryShuffle', '随机一句'))}`;

    if (!found.length) {
      $('#lib-cards').innerHTML = `
        <div class="empty-box">
          <strong>${esc(t('unmatchedTitle', '没有匹配的话术'))}</strong>
          <div class="empty-actions" style="margin-top:14px">
            <button type="button" data-do="reset">${esc(t('libraryAll', '查看全部'))}</button>
            <button type="button" class="primary" data-do="add">${esc(t('libraryAdd', '新增话术'))}</button>
          </div>
        </div>`;
      return;
    }

    const displayList = ui.library.randomID ? found.filter(x => x.id === ui.library.randomID) : found.slice(0, ui.library.visibleLimit);
    const hasMore = !ui.library.randomID && found.length > ui.library.visibleLimit;

    $('#lib-cards').innerHTML =
      (ui.library.randomID ? `<div style="grid-column:1/-1"><button type="button" data-do="back">${esc(t('libraryBackToFilter', '← 返回筛选结果'))}</button></div>` : '') +
      displayList.map(x => renderLibraryCard(x, true)).join('') +
      (hasMore ? `<div class="load-more-wrap"><button type="button" id="lib-load-more" class="batch-btn">${esc(t('loadMore', '加载更多'))} (${displayList.length} / ${found.length})</button></div>` : '');
  }

  function goLibraryCategory(catId) {
    ui.library.categoryId = catId || '';
    ui.library.visibleLimit = PAGE_SIZE;
    try { localStorage.setItem(lastCatKey, ui.library.categoryId); } catch {}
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

    if (tab === 'custom' || tab === 'all') {
      for (const c of custom) {
        items.push({ ...c, _kind: 'custom' });
        seen.add(c.id);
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

    $('#fav-desc').textContent = `${stars.size} ${t('libraryFavOnly', '收藏')} · ${custom.length} ${t('libraryCustom', '自建')}`;

    if (!items.length) {
      $('#fav-cards').innerHTML = `
        <div class="empty-box">
          <strong>${esc(tab === 'custom' ? t('favEmptyCustomTitle', '还没有自建话术') : t('favEmptyTitle', '这里还没有收藏内容'))}</strong>
          <p>${esc(t('favEmptyDesc', ''))}</p>
          <div class="empty-actions">
            <button type="button" class="primary" data-jump-view="chat">${esc(t('favGoChat', '去聊天页试试'))}</button>
            <button type="button" data-do="add">${esc(t('favAddCustom', '新增自建话术'))}</button>
          </div>
        </div>`;
      return;
    }

    $('#fav-cards').innerHTML = items.map(x => renderLibraryCard(x, true)).join('');
  }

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
      const prevEl = $('#reply-prev-input');
      if (prevEl) prevEl.value = '';
      if (ui.mode === 'reply') {
        ui.reply.manualTopicId = '';
        ui.reply.result = null;
        ui.reply.batch = [];
        $('#reply-results').hidden = true;
        $('#reply-results').innerHTML = '';
        $('#reply-hero').hidden = false;
      }
      prefs.goal = 'auto';
      syncPrefControls();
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

  function lookupItemById(id) {
    return custom.find(x => x.id === id) || catalogMap.get(id) || null;
  }

  function handleCardClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;

    if (btn.id === 'lib-load-more') {
      ui.library.visibleLimit += PAGE_SIZE;
      renderLibrary();
      return;
    }
    if (btn.dataset.jumpView) { switchView(btn.dataset.jumpView); return; }
    if (btn.dataset.goLibrary !== undefined) {
      switchView('library');
      goLibraryCategory('');
      $('#lib-q').value = btn.dataset.goLibrary;
      renderLibrary();
      return;
    }
    if (btn.dataset.pickTopic) { ui.reply.manualTopicId = btn.dataset.pickTopic; runReply(true); return; }
    if (btn.dataset.pickIntent) { ui.polish.manualIntentId = btn.dataset.pickIntent; runPolish(true); return; }

    if (btn.id === 'reply-more' && ui.reply.result?.status === 'matched') {
      if (feedbackStore) feedbackStore.recordRefresh(ui.reply.result.topic.id);
      const { batch, remaining } = engine.selectDiverseBatch(ui.reply.result.options, ui.reply.seenIds, prefs, {
        isSensitive: ui.reply.result.safety,
        isBoundary: ui.reply.result.isBoundary,
        target: ui.reply.result.targetSweetSpot,
        sceneType: ui.reply.result.topic.sceneType,
        rotation: feedbackStore ? feedbackStore.getRotationState() : null
      });
      if (feedbackStore) feedbackStore.recordShown(batch, ui.reply.result.topic.id);
      ui.reply.batch = batch;
      renderReplyBatch(ui.reply.result, batch, remaining);
      return;
    }
    if (btn.id === 'opener-more' && ui.opener.result?.status === 'matched') {
      if (feedbackStore) feedbackStore.recordRefresh(ui.opener.scenarioId);
      const { batch, remaining } = engine.selectDiverseBatch(ui.opener.result.options, ui.opener.seenIds, prefs, {
        isSensitive: ui.opener.result.safety,
        isBoundary: ui.opener.result.isBoundary,
        target: ui.opener.result.targetSweetSpot,
        sceneType: ui.opener.result.scenario?.sceneType || 'daily',
        rotation: feedbackStore ? feedbackStore.getRotationState() : null
      });
      if (feedbackStore) feedbackStore.recordShown(batch, ui.opener.scenarioId, 'opener');
      ui.opener.batch = batch;
      renderOpenerBatch(ui.opener.result, batch, remaining);
      return;
    }
    if (btn.id === 'polish-more' && ui.polish.result?.status === 'matched') {
      if (feedbackStore) feedbackStore.recordRefresh(ui.polish.result.intent?.id);
      const { batch, remaining } = engine.selectDiverseBatch(ui.polish.result.options, ui.polish.seenIds, prefs, {
        isSensitive: ui.polish.result.safety,
        isBoundary: ui.polish.result.isBoundary,
        target: ui.polish.result.targetSweetSpot,
        sceneType: ui.polish.result.intent?.sceneType || 'daily',
        rotation: feedbackStore ? feedbackStore.getRotationState() : null
      });
      if (feedbackStore) feedbackStore.recordShown(batch, ui.polish.result.intent?.id, 'polish');
      ui.polish.batch = batch;
      renderPolishBatch(ui.polish.result, batch, remaining);
      return;
    }

    const doAct = btn.dataset.do;
    if (!doAct) return;
    if (doAct === 'back') { ui.library.randomID = null; renderLibrary(); return; }
    if (doAct === 'reset') { goLibraryCategory(''); return; }
    if (doAct === 'add') { openEditor(); return; }

    const card = btn.closest('article');
    if (!card) return;
    const item = lookupItemById(card.dataset.id);
    if (!item) return;

    const activeSource = ui.view === 'library' || ui.view === 'favorites'
      ? 'library'
      : (ui.mode === 'opener' ? 'opener' : (ui.mode === 'polish' ? 'polish' : 'reply'));
    const activeTopic = activeSource === 'library'
      ? (item.categoryId || 'library')
      : (activeSource === 'opener' ? ui.opener.scenarioId : (activeSource === 'polish' ? ui.polish.result?.intent?.id : ui.reply.result?.topic?.id));

    if (doAct === 'copy') {
      if (item.contentType === 'advice' || item.contentType === 'noReply' || !item.primary) return;
      const cards = [...(card.parentElement?.querySelectorAll('article.phrase-card') || [])];
      const pos = cards.indexOf(card) + 1;
      copyText(item.primary).then(ok => {
        if (ok && feedbackStore) {
          feedbackStore.recordCopy(item, activeTopic, pos || 1, activeSource, true);
        }
      });
    } else if (doAct === 'like' || doAct === 'dislike') {
      if (!feedbackStore || !feedbackStore.isEnabled()) {
        return;
      }
      const res = feedbackStore.recordVote(item, doAct, activeTopic, activeSource);
      card.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('active'));
      if (res.activeVote === doAct) {
        btn.classList.add('active');
        toast(doAct === 'like' ? t('voteLikedToast', '已记录：喜欢') : t('voteDislikedToast', '已降低这条的推荐优先级'));
      }
    } else if (doAct === 'copy2') {
      copyText(item.nextPrimary);
    } else if (doAct === 'next') {
      const follow = card.querySelector('.follow-box');
      if (!follow) return;
      follow.hidden = !follow.hidden;
      btn.setAttribute('aria-expanded', String(!follow.hidden));
      btn.innerHTML = follow.hidden
        ? `${esc(t('followToggleOpen', '怎么接'))} ${icon('down')}`
        : `${esc(t('followToggleClose', '收起'))} ${icon('up')}`;
    } else if (doAct === 'star') {
      const on = !stars.has(item.id);
      if (on) stars.add(item.id);
      else stars.delete(item.id);
      saveUserData();
      $$(`article[data-id="${CSS.escape(item.id)}"] button[data-do="star"]`).forEach(b => {
        b.classList.toggle('saved', on);
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', on ? t('starRemove', '取消收藏') : t('starAdd', '收藏这条'));
      });
      if (ui.view === 'favorites') renderFavorites();
      if (ui.view === 'library' && (ui.library.favOnly || ui.library.categoryId === '__fav__') && !on) renderLibrary();
      toast(!persist ? t('tempModeToast', '临时模式') : on ? t('starAddedToast', '已收藏') : t('starRemovedToast', '已取消收藏'));
    } else if (doAct === 'edit') {
      openEditor(item);
    } else if (doAct === 'del') {
      if (confirm(t('deleteConfirm', '删除这条自建话术？'))) {
        custom = custom.filter(v => v.id !== item.id);
        stars.delete(item.id);
        saveUserData();
        renderLibrary();
        renderFavorites();
        toast(t('deletedToast', '已删除'));
      }
    }
  }

  function openEditor(x) {
    editingId = x?.id || null;
    const f = $('#edit');
    f.reset();
    $('#etitle').textContent = x ? t('editorTitleEdit', '编辑话术') : t('editorTitleAdd', '新增话术');
    $('#error').textContent = '';
    f.elements.namedItem('cat').value = x?.categoryId || (catById.has(ui.library.categoryId) ? ui.library.categoryId : cats[0]?.id || '');
    for (const k of CUSTOM_FIELDS) {
      if (f.elements.namedItem(k)) f.elements.namedItem(k).value = x?.[k] || '';
    }
    $('#edit details').open = Boolean(x?.when);
    $('#editor').showModal();
  }

  function renderFeedbackSummary() {
    const el = $('#feedback-summary');
    const toggle = $('#stats-enabled');
    if (!el || !feedbackStore) return;
    if (toggle) toggle.checked = feedbackStore.isEnabled();
    const rep = feedbackStore.buildReport();
    if (!rep.hasData) {
      el.textContent = t('statsEmpty', '暂无使用数据');
    } else {
      const shown = rep.topics.reduce((s, x) => s + x.shown, 0);
      const copied = rep.topics.reduce((s, x) => s + x.copied, 0);
      const kb = (rep.storageBytes / 1024).toFixed(1);
      el.textContent = `${shown} / ${copied} · ${kb} KB`;
    }
  }

  function openBackup() {
    $('#stats').textContent = `${custom.length} ${t('libraryCustom', '自建')} · ${stars.size} ${t('libraryFavOnly', '收藏')}${persist ? '' : ' · ' + t('tempModeToast', '')}`;
    $('#status').textContent = '';
    renderFeedbackSummary();
    $('#manager').showModal();
  }

  function downloadText(filename, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  function downloadJson(name, value) {
    downloadText(`${name}.json`, JSON.stringify(value, null, 2), 'application/json');
  }

  function bindEvents() {
    $$('[data-view]').forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    $$('.mode-btn').forEach(btn => btn.addEventListener('click', () => switchMode(btn.dataset.mode)));

    // Inline preference selects: immediate apply (<= 2 clicks)
    $('#inline-stage').addEventListener('change', e => { prefs.stage = Number(e.target.value); onPrefsChanged(); });
    $('#inline-personality').addEventListener('change', e => { prefs.personality = e.target.value; onPrefsChanged(); });
    $('#inline-goal').addEventListener('change', e => { prefs.goal = e.target.value; onPrefsChanged(); });

    // Backup top gear dialog
    $('#open-prefs').addEventListener('click', () => { renderPrefDialog(); $('#pref-dialog').showModal(); });
    $('#pref-dialog').addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.prefStage) { prefs.stage = Number(btn.dataset.prefStage); onPrefsChanged(); }
      else if (btn.dataset.prefPers) { prefs.personality = btn.dataset.prefPers; onPrefsChanged(); }
      else if (btn.dataset.prefGoal) { prefs.goal = btn.dataset.prefGoal; onPrefsChanged(); }
    });

    // IME-safe Reply textarea (Chinese IME Enter never misfires; Shift+Enter newline)
    $('#reply-input').addEventListener('compositionstart', () => { isComposingReply = true; });
    $('#reply-input').addEventListener('compositionend', () => { isComposingReply = false; });
    $('#reply-input').addEventListener('input', updateReplySampleVisibility);
    $('#reply-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposingReply && e.keyCode !== 229) {
        e.preventDefault();
        ui.reply.manualTopicId = '';
        runReply(true);
      }
    });
    $('#reply-submit').addEventListener('click', () => { ui.reply.manualTopicId = ''; runReply(true); });
    $('#reply-clear').addEventListener('click', () => {
      $('#reply-input').value = '';
      if ($('#reply-prev-input')) $('#reply-prev-input').value = '';
      ui.reply.manualTopicId = '';
      ui.reply.result = null;
      ui.reply.seenIds.clear();
      prefs.goal = 'auto';
      syncPrefControls();
      renderPrefDialog();
      $('#reply-results').hidden = true;
      $('#reply-results').innerHTML = '';
      $('#reply-hero').hidden = false;
      updateReplySampleVisibility();
      $('#reply-input').focus();
    });
    $('#reply-paste').addEventListener('click', async () => {
      if (!navigator.clipboard?.readText) { toast(t('pasteUnsupported', '请手动粘贴')); $('#reply-input').focus(); return; }
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) { toast(t('pasteEmpty', '剪贴板为空')); return; }
        $('#reply-input').value = text.trim();
        ui.reply.manualTopicId = '';
        runReply(true);
      } catch {
        toast(t('pasteDenied', '请手动粘贴'));
        $('#reply-input').focus();
      }
    });
    $('#reply-samples').addEventListener('click', e => {
      const chip = e.target.closest('button.chip');
      if (!chip) return;
      const prevEl = $('#reply-prev-input');
      if (prevEl) prevEl.value = '';
      $('#reply-input').value = chip.textContent;
      ui.reply.manualTopicId = '';
      runReply(true);
    });
    const prevInputEl = $('#reply-prev-input');
    if (prevInputEl) {
      prevInputEl.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          if ($('#reply-input').value.trim()) {
            ui.reply.manualTopicId = '';
            runReply(true);
          } else {
            $('#reply-input').focus();
          }
        }
      });
    }
    $('#reply-results').addEventListener('change', e => {
      if (e.target.id === 'reply-topic-switch' || e.target.id === 'reply-topic-fallback') {
        if (!e.target.value) return;
        ui.reply.manualTopicId = e.target.value;
        runReply(true);
      }
    });

    $('#opener-grid').addEventListener('click', e => {
      const card = e.target.closest('[data-opener-id]');
      if (card) runOpener(card.dataset.openerId, true);
    });

    // IME-safe Polish textarea
    $('#polish-input').addEventListener('compositionstart', () => { isComposingPolish = true; });
    $('#polish-input').addEventListener('compositionend', () => { isComposingPolish = false; });
    $('#polish-input').addEventListener('input', updatePolishSampleVisibility);
    $('#polish-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposingPolish && e.keyCode !== 229) {
        e.preventDefault();
        ui.polish.manualIntentId = '';
        runPolish(true);
      }
    });
    $('#polish-submit').addEventListener('click', () => { ui.polish.manualIntentId = ''; runPolish(true); });
    $('#polish-clear').addEventListener('click', () => {
      $('#polish-input').value = '';
      ui.polish.manualIntentId = '';
      ui.polish.result = null;
      ui.polish.seenIds.clear();
      prefs.goal = 'auto';
      syncPrefControls();
      renderPrefDialog();
      $('#polish-results').hidden = true;
      $('#polish-results').innerHTML = '';
      $('#polish-hero').hidden = false;
      updatePolishSampleVisibility();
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

    // Library More Menu
    $('#lib-more-btn').addEventListener('click', e => {
      e.stopPropagation();
      const menu = $('#lib-more-menu');
      menu.hidden = !menu.hidden;
      $('#lib-more-btn').setAttribute('aria-expanded', String(!menu.hidden));
    });
    document.addEventListener('click', () => {
      const menu = $('#lib-more-menu');
      if (menu && !menu.hidden) {
        menu.hidden = true;
        $('#lib-more-btn').setAttribute('aria-expanded', 'false');
      }
    });

    $('#lib-nav').addEventListener('click', e => {
      const btn = e.target.closest('button[data-cat-id]');
      if (btn) goLibraryCategory(btn.dataset.catId);
    });
    $('#lib-mobile-cat').addEventListener('change', e => goLibraryCategory(e.target.value));
    $('#lib-q').addEventListener('input', () => { ui.library.randomID = null; ui.library.visibleLimit = PAGE_SIZE; renderLibrary(); });
    $('#lib-level').addEventListener('change', () => { ui.library.randomID = null; ui.library.visibleLimit = PAGE_SIZE; renderLibrary(); });
    $('#lib-nextonly').addEventListener('click', () => { ui.library.nextOnly = !ui.library.nextOnly; ui.library.randomID = null; ui.library.visibleLimit = PAGE_SIZE; renderLibrary(); });
    $('#lib-favonly').addEventListener('click', () => { ui.library.favOnly = !ui.library.favOnly; ui.library.randomID = null; ui.library.visibleLimit = PAGE_SIZE; renderLibrary(); });
    $('#lib-shuffle').addEventListener('click', () => {
      let a = getLibraryMatches();
      if (a.length > 1) a = a.filter(x => x.id !== ui.library.randomID);
      if (a.length) { ui.library.randomID = a[Math.floor(Math.random() * a.length)].id; renderLibrary(); }
    });

    $$('[data-fav-tab]').forEach(btn => btn.addEventListener('click', () => {
      ui.favorites.tab = btn.dataset.favTab;
      renderFavorites();
    }));

    $('.app-main').addEventListener('click', handleCardClick);
    $('#lib-add').addEventListener('click', () => openEditor());
    $('#fav-add').addEventListener('click', () => openEditor());
    $('#lib-backup').addEventListener('click', openBackup);
    $('#fav-backup').addEventListener('click', openBackup);
    $$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

    $('#edit').addEventListener('submit', e => {
      e.preventDefault();
      const raw = { id: editingId || 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2) };
      for (const [k, v] of new FormData(e.target)) raw[k] = String(v).trim();
      const item = migrateCustomItem(raw);
      if (!isValidCustom(item)) { $('#error').textContent = t('editorError', '请填写必填项'); return; }
      if (editingId) custom = custom.map(x => x.id === editingId ? item : x);
      else custom.unshift(item);
      saveUserData();
      $('#editor').close();
      renderLibrary();
      renderFavorites();
      toast(persist ? t('editorSavedToast', '已保存') : t('tempModeToast', '临时模式'));
    });

    $('#export').addEventListener('click', () => downloadJson(`${settings.brand?.name || 'chat'}-backup`, buildBackup()));
    $('#all').addEventListener('click', () => downloadJson(`${settings.brand?.name || 'chat'}-all`, { ...buildBackup(), base: basePhrases }));
    if ($('#stats-enabled')) {
      $('#stats-enabled').addEventListener('change', e => {
        if (feedbackStore) feedbackStore.setEnabled(e.target.checked);
        renderFeedbackSummary();
      });
    }
    if ($('#stats-export-json')) {
      $('#stats-export-json').addEventListener('click', () => {
        if (feedbackStore) downloadJson(`${settings.packId || 'chat'}-stats`, feedbackStore.buildReport());
      });
    }
    if ($('#stats-export-csv')) {
      $('#stats-export-csv').addEventListener('click', () => {
        if (feedbackStore) downloadText(`${settings.packId || 'chat'}-stats.csv`, feedbackStore.exportCsv(), 'text/csv;charset=utf-8');
      });
    }
    if ($('#stats-clear')) {
      $('#stats-clear').addEventListener('click', () => {
        if (feedbackStore) feedbackStore.clearStats();
        renderFeedbackSummary();
        toast(t('statsClearedToast', '已清空本地统计'));
      });
    }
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
        toast(persist ? t('backupImportOk', '合并成功') : t('tempModeToast', '临时模式'));
      } catch {
        $('#status').textContent = t('backupImportErr', '无法识别备份文件');
      }
      e.target.value = '';
    });
  }

  async function init() {
    hydrateIcons();
    bindEvents();
    const dataDir = getSafeDataDir();

    try {
      const [settingsRes, rulesRes, scoringRes, phrasesRes, topicsRes, openersRes, polishRes] = await Promise.all([
        fetch(`${dataDir}/settings.json`),
        fetch(`${dataDir}/rules.json`),
        fetch(`${dataDir}/scoring.json`),
        fetch(`${dataDir}/chat-phrases.json`),
        fetch(`${dataDir}/reply-topics.json`),
        fetch(`${dataDir}/openers.json`),
        fetch(`${dataDir}/polish-templates.json`)
      ]);

      if (!settingsRes.ok || !phrasesRes.ok) throw new Error('core data fetch failed');

      settings = await settingsRes.json();
      const rules = rulesRes.ok ? await rulesRes.json() : {};
      const scoring = scoringRes.ok ? await scoringRes.json() : {};
      const phrasesDoc = await phrasesRes.json();
      replyTopics = topicsRes.ok ? await topicsRes.json() : [];
      openersData = openersRes.ok ? await openersRes.json() : { scenarios: [] };
      polishData = polishRes.ok ? await polishRes.json() : { intents: [] };

      storageKey = settings.storageKey || 'liaoliangju-id-v1';
      prefsKey = settings.prefsKey || 'liaoliangju-prefs-v1';
      lastCatKey = `${storageKey}-last-cat`;
      if (window.LiaoFeedback && typeof window.LiaoFeedback.createStore === 'function') {
        feedbackStore = window.LiaoFeedback.createStore(storageKey);
      }

      cats = (settings.categories || []).length
        ? settings.categories
        : (phrasesDoc.categories || []).map(c => typeof c === 'string' ? { id: c, label: c } : c);

      catById = new Map(cats.map(c => [c.id, c]));
      catByLabel = new Map();
      for (const c of cats) {
        catByLabel.set(c.label, c);
        if (c.legacy) catByLabel.set(c.legacy, c);
      }

      $('#lib-mobile-cat').innerHTML =
        `<option value="">${esc(t('libraryAll', '全部话术'))}</option>` +
        `<option value="__custom__">${esc(t('libraryCustom', '我的新增'))}</option>` +
        `<option value="__fav__">${esc(t('libraryFavorites', '我的收藏'))}</option>` +
        cats.map(c => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');

      $('#edit [name=cat]').innerHTML = cats.map(c =>
        `<option value="${esc(c.id)}">${esc(c.label)}</option>`
      ).join('');

      let lexicon = null;
      if (settings.primaryField === 'id') {
        try {
          const lexRes = await fetch(`${dataDir}/lexicon-id.json`);
          if (lexRes.ok) lexicon = await lexRes.json();
        } catch (_) {
          lexicon = null;
        }
      }

      if (settings.primaryField === 'id' && window.createSparioRouter) {
        try {
          const m = await fetch(`${dataDir}/spario-model.json`);
          if (!m.ok) throw new Error('Missing classifier (' + m.status + ')');
          let cards = null;
          try {
            const c = await fetch(`${dataDir}/spario-cards.json`);
            if (c.ok) cards = await c.json();
          } catch (_) {
            cards = null;
          }
          offlineRouter = window.createSparioRouter(await m.json(), replyTopics, cards);
        } catch (err) {
          offlineRouter = null;
          console.warn('Spario: falling back to base rule matcher', err);
          const panel = $('#panel-reply');
          if (panel && !$('#model-fallback-banner')) {
            const banner = document.createElement('div');
            banner.id = 'model-fallback-banner';
            banner.setAttribute('role', 'status');
            banner.style.cssText = 'margin:0 0 10px;padding:8px 12px;border-radius:10px;font-size:12px;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;';
            banner.textContent = settings.ui?.modelFallbackNotice || 'Offline enhanced model is not loaded; falling back to the base rule engine.';
            panel.prepend(banner);
          }
        }
      }

      engine = M.createEngine({
        settings,
        rules,
        scoring,
        phrases: phrasesDoc.phrases || [],
        topics: replyTopics,
        openers: openersData,
        polish: polishData,
        lexicon
      });

      basePhrases = [...engine.phraseMap.values()].map(p => ({
        ...p,
        categoryId: resolveCategoryId(p.categoryId || p.cat),
        cat: catById.get(resolveCategoryId(p.categoryId || p.cat))?.label || p.cat
      }));

      applySettingsToDom();
      loadPrefs();
      syncPrefControls();
      buildCatalog();
      renderOpenerGrid();

      try {
        const stored = localStorage.getItem(storageKey) || localStorage.getItem('liaoliangju-id-v1');
        if (stored) mergeBackup(JSON.parse(stored));
        localStorage.setItem(storageKey + 'check', '1');
        localStorage.removeItem(storageKey + 'check');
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
          <h3>${esc(t('loadErrorTitle', '数据暂时没能加载'))}</h3>
          <p>${esc(t('loadErrorDesc', '请通过网页服务器访问本页面。'))}</p>
          <button type="button" class="primary" onclick="location.reload()">${esc(t('reloadButton', '重新加载'))}</button>
        </div>`;
    }
  }

  init();
})();
