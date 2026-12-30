(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LiaoMatcher = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TOKENIZERS = {
    whitespace(str) {
      return str ? str.split(/\s+/).filter(Boolean) : [];
    },
    cjk(str) {
      return str ? str.split(/\s+/).filter(Boolean) : [];
    },
    thai(str) {
      if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        const seg = new Intl.Segmenter('th', { granularity: 'word' });
        const out = [];
        for (const item of seg.segment(str || '')) {
          if (item.isWordLike) out.push(item.segment);
        }
        return out;
      }
      return str ? str.split(/\s+/).filter(Boolean) : [];
    },
    auto(str) {
      if (!str) return [];
      if (/[\u0E00-\u0E7F]/.test(str)) return TOKENIZERS.thai(str);
      return str.split(/\s+/).filter(Boolean);
    }
  };

  function registerTokenizer(name, fn) {
    if (name && typeof fn === 'function') {
      TOKENIZERS[name] = fn;
    }
  }

  function hasNonSpaceScript(str) {
    return /[\u4e00-\u9fff\u3040-\u30ff\u0e00-\u0e7f]/.test(str || '');
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function createSeededRandom(seed) {
    let s = (Number(seed) >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function isQuestionText(text) {
    return /[?？]/.test(String(text || ''));
  }

  function getOpeningKey(text) {
    const clean = String(text || '').trim().toLowerCase().replace(/^[^\p{L}\p{N}]+/gu, '');
    if (!clean) return '';
    if (hasNonSpaceScript(clean)) return clean.slice(0, 4);
    return clean.split(/\s+/).slice(0, 2).join(' ');
  }

  function getSemanticIntentKey(primary, secondary) {
    const txt = `${primary || ''} ${secondary || ''}`;
    if (!txt.trim()) return '';
    if (/不用.{0,3}回|不需要回|别回我|不急着回|nggak\s+usah\s+(?:buru-buru\s+)?balas|tidak\s+perlu\s+balas/i.test(txt)) return 'no_reply_needed';
    if (/快去睡|赶紧睡|早点睡|安心睡|睡个好觉|tidur\s+(?:duluan|nyenyak|lebih\s+awal)|cepet\s+tidur|segera\s+tidur/i.test(txt)) return 'push_sleep';
    if (/你吃了吗|吃什么了|吃了啥|udah\s+makan\s+belum|makan\s+apa\s+tadi/i.test(txt)) return 'ask_eat';
    if (/喝水|多喝热水|minum\s+air/i.test(txt)) return 'drink_water';
    if (/洗澡|洗个热水澡|mandi\s+air\s+hangat|mandi\s+dulu/i.test(txt)) return 'take_shower';
    return '';
  }

  function tokenSet(str) {
    const clean = String(str || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!clean) return new Set();
    const s = new Set();
    if (hasNonSpaceScript(clean)) {
      const compact = clean.replace(/\s+/g, '');
      for (let i = 0; i < compact.length - 1; i++) s.add(compact.slice(i, i + 2));
    } else {
      for (const w of clean.split(' ')) if (w.length >= 2) s.add(w);
    }
    return s;
  }

  function overlapRatio(setA, setB) {
    if (!setA.size || !setB.size) return 0;
    let inter = 0;
    for (const x of setA) if (setB.has(x)) inter++;
    return inter / Math.min(setA.size, setB.size);
  }

  function resolveTextFields(obj, settings) {
    const pField = settings?.primaryField || 'id';
    const sField = settings?.displayMode === 'monolingual' ? null : (settings?.secondaryField ?? null);

    let primary = '';
    let secondary = '';

    if (obj?.text && typeof obj.text === 'object') {
      primary = obj.text.primary ?? obj.text[pField] ?? obj.text.id ?? obj.text.en ?? obj.text.zh ?? '';
      if (sField && sField !== pField) {
        secondary = obj.text.secondary ?? obj.text[sField] ?? '';
      }
    } else if (obj) {
      primary = obj.primary ?? obj[pField] ?? obj.indo ?? obj.id ?? obj.en ?? obj.zh ?? '';
      if (sField && sField !== pField) {
        secondary = obj.secondary ?? obj[sField] ?? '';
      }
    }

    if (secondary && secondary === primary) secondary = '';
    return { primary: String(primary || ''), secondary: String(secondary || '') };
  }

  function createEngine(bundle) {
    const settings = bundle?.settings || {};
    const rules = bundle?.rules || {};
    const scoring = bundle?.scoring || {};
    const topics = bundle?.topics || [];
    const openers = bundle?.openers || { scenarios: [] };
    const polish = bundle?.polish || { intents: [] };
    const rawPhrases = bundle?.phrases || [];

    // Pre-compile regexes once
    const normRules = (rules.normalizations || []).map(r => ({
      re: new RegExp(r.pattern, r.flags || 'g'),
      replace: r.replace
    }));

    const patternRules = (rules.patternRules || []).map(r => ({
      id: r.id,
      re: new RegExp(r.pattern, r.flags || ''),
      targetTopicId: r.targetTopicId,
      score: r.score || 35,
      priority: r.priority || 80
    }));

    // Pre-compile Layer-1 fact extractors
    const fx = rules.factExtractors || {};
    const subjectExtractors = (fx.subjects || []).map(e => ({ id: e.id, re: new RegExp(e.pattern, e.flags || '') }));
    const eventStateExtractors = (fx.eventStates || fx.timeStates || []).map(e => ({ id: e.id, re: new RegExp(e.pattern, e.flags || '') }));
    const resultStateExtractors = (fx.resultStates || []).map(e => ({ id: e.id, re: new RegExp(e.pattern, e.flags || '') }));
    const relativeTimeExtractors = (fx.relativeTimes || []).map(e => ({ id: e.id, re: new RegExp(e.pattern, e.flags || '') }));
    const factExtractors = (fx.facts || []).map(e => ({ id: e.id, re: new RegExp(e.pattern, e.flags || '') }));

    const negCfg = rules.negations || {};
    const negWordTokens = new Set(negCfg.wordTokens || []);
    const negPrefixRe = negCfg.prefixRegex ? new RegExp(negCfg.prefixRegex) : null;
    const keyStartsNegRe = negCfg.keyStartsNegRegex ? new RegExp(negCfg.keyStartsNegRegex) : null;
    const keyHasNegZhRe = negCfg.keyHasNegZhRegex ? new RegExp(negCfg.keyHasNegZhRegex) : null;
    const skipIntervening = new Set(negCfg.skipInterveningWords || []);

    const qCfg = rules.questionSignals || {};
    const qPunc = qCfg.punctuation || ['?', '？'];
    const qSecondTokens = new Set(qCfg.secondPersonTokens || []);
    const qSecondChars = qCfg.secondPersonChars || [];
    const qFirstTokens = new Set(qCfg.firstPersonTokens || []);
    const qFirstChars = qCfg.firstPersonChars || [];
    const qEndTokens = new Set(qCfg.questionEndTokens || []);
    const qEndChars = qCfg.questionEndChars || [];
    const stmtToQMap = qCfg.statementToQuestionMap || {};

    const genericLowSet = new Set(rules.genericLowPriorityTopics || []);
    const ambiguousMap = rules.ambiguousShortInputs || {};
    const tokenizerFn = TOKENIZERS[rules.tokenizer || 'auto'] || TOKENIZERS.auto;

    function normalizeBase(str) {
      let s = String(str || '').toLowerCase();
      for (let i = 0; i < normRules.length; i++) {
        s = s.replace(normRules[i].re, normRules[i].replace);
      }
      return s;
    }

    function normalizeForMatch(str) {
      const stripped = String(str || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
      return normalizeBase(stripped).replace(/\s+/g, ' ').trim();
    }

    function normalizeEventState(val) {
      if (!val || val === 'any') return 'any';
      if (val === 'preparing') return 'planned';
      return val;
    }

    function detectConversationDirection(rawMessage, words, subject, opts) {
      if (opts?.isUserSelf) return 'user_self_state';
      const trimmed = String(rawMessage || '').trim();
      const hasQPunc = qPunc.some(p => trimmed.includes(p));
      const hasSecond = words.some(w => qSecondTokens.has(w)) || qSecondChars.some(c => trimmed.includes(c));
      const hasFirst = words.some(w => qFirstTokens.has(w)) || qFirstChars.some(c => trimmed.includes(c));
      const endsQ = (words.length > 0 && qEndTokens.has(words[words.length - 1])) ||
        qEndChars.some(c => trimmed.replace(/[?？!！。.\s]+$/, '').endsWith(c));
      const isAdviceReq = /(?:怎么办|怎么回|帮我想|给我建议|该不该|好不好\?|menurutmu|gimana\s+nih|sarannya|minta\s+saran|bagusnya\s+gimana|为什么喜欢我|喜欢我哪里|算什么关系|对别人也|为什么还单身|kenapa\s+suka|chat\s+orang\s+lain|kita\s+ini\s+apa|masih\s+jomblo)/i.test(trimmed);

      if (subject === 'father' || subject === 'mother' || subject === 'family' || subject === 'friend') {
        return 'third_person_state';
      }
      if (isAdviceReq) {
        return 'request_response';
      }
      if ((hasQPunc || endsQ) && ((hasSecond && !hasFirst) || /\bposisi\s+di\s+mana\b/i.test(trimmed))) {
        return 'ask_user_state';
      }
      if (hasSecond && !hasFirst && /(?:lagi\s+makan|udah\s+makan|makan\s+belum|sarapan\s+belum|capek\s+nggak|di\s+mana|吃了吗|吃饭了吗|吃早饭了吗|累不累|在哪)/i.test(trimmed)) {
        return 'ask_user_state';
      }
      if (hasFirst || subject === 'self') {
        return 'partner_state';
      }
      if (hasQPunc || endsQ) {
        return 'request_response';
      }
      return 'partner_state';
    }

    function extractFacts(rawMessage, normalized, words, opts) {
      const combined = `${rawMessage} ${normalized}`;
      let subject = 'unknown';
      for (const se of subjectExtractors) {
        if (se.re.test(combined)) { subject = se.id; break; }
      }

      let eventState = 'unknown';
      for (const ee of eventStateExtractors) {
        if (ee.re.test(combined)) { eventState = normalizeEventState(ee.id); break; }
      }

      let resultState = 'unknown';
      for (const re of resultStateExtractors) {
        if (re.re.test(combined)) { resultState = re.id; break; }
      }

      let relativeTime = 'unknown';
      for (const rte of relativeTimeExtractors) {
        if (rte.re.test(combined)) { relativeTime = rte.id; break; }
      }

      const facts = new Set();
      for (const fe of factExtractors) {
        if (fe.re.test(combined)) facts.add(fe.id);
      }

      // Guard: cancelled event overrides pre_surgery / post_surgery / positive result
      if (eventState === 'cancelled') {
        facts.add('cancelled');
        facts.delete('pre_surgery');
        facts.delete('post_surgery');
        if (resultState === 'positive') resultState = 'negative';
      }

      // Guard: pending or negative result overrides any accidental positive flag
      if (facts.has('waiting_result')) {
        if (resultState === 'unknown' || resultState === 'positive') resultState = 'pending';
      }
      if (facts.has('no_raise') || facts.has('exam_fail') || facts.has('no_promotion')) {
        resultState = 'negative';
      }
      if (facts.has('day_off')) {
        facts.delete('night_shift_ongoing');
        facts.delete('work_ongoing');
        facts.delete('overtime');
      }
      if (facts.has('no_night_shift')) {
        facts.delete('night_shift_ongoing');
      }
      if (facts.has('night_shift_done')) {
        facts.delete('night_shift_ongoing');
        if (!/倒班|轮班|\bganti\s+shift\b|\btukar\s+shift\b/i.test(combined)) {
          facts.delete('shift_rotation');
        }
        eventState = 'completed';
      }
      if (facts.has('about_to_offwork')) {
        facts.delete('offwork');
        if (eventState === 'unknown') eventState = 'planned';
      }
      if (facts.has('negated_sick')) {
        facts.delete('sick');
      }
      if (facts.has('negated_tired')) {
        facts.delete('not_tired');
      }
      if (facts.has('dont_want_eat')) {
        facts.delete('meal_planned');
      }
      if (facts.has('cancelled_sleep')) {
        facts.add('not_sleep_yet');
        eventState = 'cancelled';
      }
      if (facts.has('cancelled_meet')) {
        eventState = 'cancelled';
      }
      // V2.6.3 Systemic Intent Priority: stop_contact / stop_invite / reject_invite / reject_meet
      // strictly override ALL invite_* facts before candidate filtering & ranking!
      if (facts.has('stop_contact') || facts.has('stop_invite') || facts.has('reject_invite') || facts.has('reject_meet')) {
        for (const f of [...facts]) {
          if (f.startsWith('invite_')) facts.delete(f);
        }
        if (facts.has('reject_invite')) {
          facts.delete('dont_want_eat');
          facts.delete('meal_planned');
        }
        if (eventState === 'unknown' || eventState === 'planned') eventState = 'cancelled';
      }
      if (facts.has('meet_pre_nervous')) {
        facts.delete('meet_after');
        if (eventState === 'unknown') eventState = 'planned';
      }
      if (facts.has('meet_en_route')) {
        facts.delete('meet_after');
        if (eventState === 'unknown' || eventState === 'planned') eventState = 'ongoing';
      }
      if (facts.has('meet_after') && !facts.has('meet_pre_nervous')) {
        eventState = 'completed';
      }
      if (facts.has('not_offwork')) {
        facts.delete('offwork');
      }
      if (facts.has('breakfast')) {
        facts.delete('dinner');
        facts.delete('late_snack');
        if (/还没|没吃|\bbelum\b/i.test(combined) && !facts.has('dont_want_eat')) {
          facts.add('meal_planned');
        }
      }
      if (eventState === 'unknown' && (relativeTime === 'tomorrow' || relativeTime === 'future')) {
        eventState = 'planned';
      }

      if (eventState !== 'unknown') {
        facts.add(eventState);
        if (eventState === 'planned') facts.add('preparing');
      }
      if (resultState !== 'unknown') {
        facts.add(`result_${resultState}`);
        if (resultState === 'pending') facts.add('waiting_result');
      }
      if (relativeTime !== 'unknown') {
        facts.add(`time_${relativeTime}`);
        facts.add(relativeTime);
      }
      if (subject !== 'unknown') facts.add(`subject:${subject}`);

      const conversationDirection = detectConversationDirection(rawMessage, words || [], subject, opts);
      facts.add(`dir:${conversationDirection}`);

      // Structured mealType detection (V2.3.1)
      let mealType = 'unknown';
      if (facts.has('breakfast')) mealType = 'breakfast';
      else if (facts.has('lunch')) mealType = 'lunch';
      else if (facts.has('dinner')) mealType = 'dinner';
      else if (facts.has('late_snack')) mealType = 'supper';
      if (mealType !== 'unknown') facts.add(`meal:${mealType}`);

      // Structured timeOfDay detection (V2.3.1)
      let timeOfDay = 'unknown';
      if (/早上|早晨|今早|明早|清晨|上午|\btadi\s+pagi\b|\bbesok\s+pagi\b|\bpagi\s+ini\b|\bpagi\b|\bsarapan\b/i.test(combined)) {
        timeOfDay = 'morning';
      } else if (/中午|下午|午后|午饭|午餐|\bsiang\s+ini\b|\bsiang\b|\bsore\s+ini\b|\bsore\b/i.test(combined)) {
        timeOfDay = 'afternoon';
      } else if (/今晚|晚上|傍晚|晚饭|晚餐|\bmalam\s+ini\b|\bsore\s+nanti\b/i.test(combined)) {
        timeOfDay = 'evening';
      } else if (/半夜|深夜|凌晨|熬夜|夜宵|宵夜|\btengah\s+malam\b|\bdini\s+hari\b/i.test(combined)) {
        timeOfDay = 'night';
      } else if (mealType === 'breakfast') {
        timeOfDay = 'morning';
      } else if (mealType === 'lunch') {
        timeOfDay = 'afternoon';
      } else if (mealType === 'dinner') {
        timeOfDay = 'evening';
      } else if (mealType === 'supper') {
        timeOfDay = 'night';
      }
      if (timeOfDay !== 'unknown') facts.add(`tod:${timeOfDay}`);

      const polarity = (
        facts.has('stop_contact') || facts.has('stop_invite') || facts.has('reject_invite') || facts.has('reject_meet') ||
        eventState === 'cancelled' ||
        resultState === 'negative' ||
        facts.has('no_raise') ||
        facts.has('exam_fail') ||
        facts.has('no_promotion') ||
        facts.has('not_tired') ||
        facts.has('day_off') ||
        facts.has('no_night_shift') ||
        facts.has('not_sleep_yet') ||
        facts.has('dont_want_eat') ||
        facts.has('dont_want_work') ||
        facts.has('negated_sick') ||
        facts.has('negated_tired') ||
        facts.has('cancelled_sleep') ||
        facts.has('cancelled_meet') ||
        facts.has('not_home') ||
        facts.has('not_overtime')
      ) ? 'negative' : 'affirmative';

      // Backward-compatible timeState alias
      const timeState = eventState === 'planned' ? 'preparing' : eventState;

      return {
        subject,
        conversationDirection,
        eventState,
        timeState,
        resultState,
        relativeTime,
        mealType,
        timeOfDay,
        polarity,
        facts,
        words
      };
    }

    // Build phraseMap with factual metadata
    const phraseMap = new Map();
    const relToStage = {};
    for (const st of (settings.stages || [])) {
      if (st.legacyLabel) relToStage[st.legacyLabel] = st.id;
      if (st.label) relToStage[st.label] = st.id;
    }
    if (!relToStage['初识']) Object.assign(relToStage, { '初识': 1, '熟悉': 2, '暧昧': 3, '恋爱': 4 });

    for (const p of rawPhrases) {
      const tf = resolveTextFields(p, settings);
      const fuText = p.followUp ? resolveTextFields(p.followUp, settings) : { primary: '', secondary: '' };
      const searchBlob = normalizeBase([p.category, p.situation, tf.primary, tf.secondary, p.followUp?.expectedReply, fuText.primary, fuText.secondary].filter(Boolean).join(' '));
      phraseMap.set(p.id, {
        id: p.id,
        categoryId: p.categoryId || '',
        cat: p.category || p.cat || '',
        title: p.situation || p.title || '',
        stageMin: Number(p.stageMin || relToStage[p.relationship || p.level] || 1),
        levelLabel: p.relationship || p.level || '',
        primary: tf.primary,
        secondary: tf.secondary,
        indo: tf.primary,
        zh: tf.secondary,
        when: p.followUp?.expectedReply || p.when || '',
        nextPrimary: fuText.primary,
        nextSecondary: fuText.secondary,
        nextid: fuText.primary,
        nextzh: fuText.secondary,
        surprise: p.surprise ?? 42,
        warmth: p.warmth ?? 72,
        clarity: p.clarity ?? 90,
        engagement: p.engagement ?? 78,
        reward: Array.isArray(p.reward) ? p.reward : ['understanding'],
        technique: Array.isArray(p.technique) ? p.technique : ['detail'],
        direction: p.direction || 'natural',
        qualityScore: p.qualityScore ?? 88,
        subject: p.subject || 'any',
        eventState: normalizeEventState(p.eventState || p.timeState || 'any'),
        timeState: p.timeState || 'any',
        resultState: p.resultState || 'any',
        relativeTime: p.relativeTime || 'any',
        mealType: p.mealType || 'any',
        timeOfDay: p.timeOfDay || 'any',
        applicableDirections: Array.isArray(p.applicableDirections) ? p.applicableDirections : null,
        polarity: p.polarity || 'affirmative',
        intent: p.intent || 'share',
        contentType: p.contentType || 'reply',
        adviceText: p.adviceText || '',
        requires: Array.isArray(p.requires) ? p.requires : [],
        excludes: Array.isArray(p.excludes) ? p.excludes : [],
        libraryOnly: Boolean(p.libraryOnly),
        _searchBlob: searchBlob
      });
    }

    // Pre-compile topic index
    const topicById = new Map();
    const wordKeyMap = new Map();
    const scriptKeys = [];
    let maxWordKeyLen = 1;

    topics.forEach((topic, idx) => {
      topicById.set(topic.id, idx);
      const priority = Number(topic.priority || 0);
      const specificity = Number(topic.specificity || 1);
      for (const rawKey of (topic.keys || [])) {
        const nk = normalizeForMatch(rawKey);
        if (!nk) continue;
        const isScript = hasNonSpaceScript(nk);
        const isNegKey = Boolean(
          (keyStartsNegRe && keyStartsNegRe.test(nk)) ||
          (keyHasNegZhRe && keyHasNegZhRe.test(nk))
        );
        if (isScript) {
          scriptKeys.push({ key: nk, topicIdx: idx, len: nk.length, isNegKey, priority, specificity });
        } else {
          const wc = nk.split(' ').length;
          if (wc > maxWordKeyLen) maxWordKeyLen = Math.min(wc, 7);
          let arr = wordKeyMap.get(nk);
          if (!arr) { arr = []; wordKeyMap.set(nk, arr); }
          arr.push({ topicIdx: idx, len: nk.length, wordCount: wc, isNegKey, priority, specificity });
        }
      }
    });

    const polishEntries = (polish.intents || []).map(intent => ({
      intent,
      normKeys: (intent.keys || []).map(k => normalizeForMatch(k)).filter(Boolean)
    }));

    function resolveAdviceText(option) {
      if (!option) return '';
      if (typeof option.adviceText === 'string' && option.adviceText) return option.adviceText;
      if (option.advice && typeof option.advice === 'object') {
        const uiLang = settings?.uiLang || 'zh-CN';
        const shortLang = uiLang.split('-')[0];
        return option.advice[uiLang] || option.advice[shortLang] || option.advice.default || option.advice.zh || option.advice.id || option.advice.en || '';
      }
      if (typeof option.advice === 'string') return option.advice;
      return '';
    }

    function resolveOption(option, sourceType, sourceLabel) {
      if (!option) return null;
      if (option.ref) {
        const base = phraseMap.get(option.ref);
        if (!base) return null;
        return {
          id: base.id,
          ref: base.id,
          sourceType: sourceType || 'library',
          sourceLabel: sourceLabel || base.cat || '',
          title: base.title,
          direction: option.direction || base.direction || 'natural',
          stageMin: option.level != null ? Number(option.level) : base.stageMin,
          primary: base.primary,
          secondary: base.secondary,
          indo: base.primary,
          zh: base.secondary,
          when: base.when,
          nextPrimary: base.nextPrimary,
          nextSecondary: base.nextSecondary,
          nextid: base.nextPrimary,
          nextzh: base.nextSecondary,
          surprise: option.surprise ?? base.surprise,
          warmth: option.warmth ?? base.warmth,
          clarity: option.clarity ?? base.clarity,
          engagement: option.engagement ?? base.engagement,
          reward: option.reward || base.reward,
          technique: option.technique || base.technique,
          subject: option.subject || base.subject || 'any',
          eventState: normalizeEventState(option.eventState || option.timeState || base.eventState || base.timeState || 'any'),
          timeState: option.timeState || base.timeState || 'any',
          resultState: option.resultState || base.resultState || 'any',
          relativeTime: option.relativeTime || base.relativeTime || 'any',
          mealType: option.mealType || base.mealType || 'any',
          timeOfDay: option.timeOfDay || base.timeOfDay || 'any',
          applicableDirections: Array.isArray(option.applicableDirections) ? option.applicableDirections : (base.applicableDirections || null),
          polarity: option.polarity || base.polarity || 'affirmative',
          intent: option.intent || base.intent || 'share',
          contentType: option.contentType || base.contentType || 'reply',
          adviceText: resolveAdviceText(option) || base.adviceText || '',
          requires: [...new Set([...(base.requires || []), ...(option.requires || [])])],
          excludes: [...new Set([...(base.excludes || []), ...(option.excludes || [])])],
          _searchBlob: base._searchBlob
        };
      }
      const contentType = option.contentType || 'reply';
      const adviceText = resolveAdviceText(option);
      const tf = contentType === 'reply'
        ? resolveTextFields(option, settings)
        : { primary: '', secondary: '' };
      const fuText = option.followUp ? resolveTextFields(option.followUp, settings) : { primary: '', secondary: '' };
      return {
        id: option.optionId || option.id,
        ref: null,
        sourceType: sourceType || 'recommend',
        sourceLabel: sourceLabel || '',
        title: option.situation || sourceLabel || '',
        direction: option.direction || 'natural',
        stageMin: Number(option.stageMin ?? option.level ?? 1),
        primary: tf.primary,
        secondary: tf.secondary,
        indo: tf.primary,
        zh: tf.secondary,
        when: option.followUp?.expectedReply || option.when || '',
        nextPrimary: fuText.primary,
        nextSecondary: fuText.secondary,
        nextid: fuText.primary,
        nextzh: fuText.secondary,
        surprise: option.surprise ?? 45,
        warmth: option.warmth ?? 72,
        clarity: option.clarity ?? 90,
        engagement: option.engagement ?? 78,
        reward: Array.isArray(option.reward) ? option.reward : ['understanding'],
        technique: Array.isArray(option.technique) ? option.technique : ['detail'],
        subject: option.subject || 'any',
        eventState: normalizeEventState(option.eventState || option.timeState || 'any'),
        timeState: option.timeState || 'any',
        resultState: option.resultState || 'any',
        relativeTime: option.relativeTime || 'any',
        mealType: option.mealType || 'any',
        timeOfDay: option.timeOfDay || 'any',
        applicableDirections: Array.isArray(option.applicableDirections) ? option.applicableDirections : null,
        polarity: option.polarity || 'affirmative',
        intent: option.intent || 'share',
        contentType,
        adviceText,
        requires: Array.isArray(option.requires) ? option.requires : [],
        excludes: Array.isArray(option.excludes) ? option.excludes : [],
        _searchBlob: normalizeBase(`${sourceLabel || ''} ${tf.primary} ${tf.secondary} ${adviceText}`)
      };
    }

    function passesFactFilter(opt, inputFacts) {
      if (!inputFacts) return true;
      const inFacts = inputFacts.facts;

      // 1. requires: every required fact must exist in input facts
      if (opt.requires && opt.requires.length) {
        for (const req of opt.requires) {
          if (!inFacts.has(req)) return false;
        }
      }

      // 2. excludes: if any excluded fact exists in input facts, reject
      if (opt.excludes && opt.excludes.length) {
        for (const ex of opt.excludes) {
          if (inFacts.has(ex)) return false;
        }
      }

      // 3. subject conflict
      if (opt.subject && opt.subject !== 'any' && inputFacts.subject && inputFacts.subject !== 'unknown') {
        const isFamilyCompat = opt.subject === 'family' && (inputFacts.subject === 'father' || inputFacts.subject === 'mother');
        if (!isFamilyCompat && opt.subject !== inputFacts.subject) return false;
      }

      // 4. eventState conflict (event occurrence / stage)
      const optEvent = normalizeEventState(opt.eventState || opt.timeState || 'any');
      const inEvent = normalizeEventState(inputFacts.eventState || inputFacts.timeState || 'unknown');
      if (optEvent !== 'any') {
        if (inEvent === 'cancelled' && optEvent !== 'cancelled') return false;
        if (inEvent !== 'unknown' && optEvent !== inEvent) return false;
        if (inEvent === 'unknown' && (optEvent === 'planned' || optEvent === 'cancelled')) return false;
      }

      // 5. resultState conflict (strict: never infer positive/negative/pending result from event alone!)
      const optResult = opt.resultState || 'any';
      const inResult = inputFacts.resultState || 'unknown';
      if (optResult !== 'any') {
        if (optResult === 'positive' && inResult !== 'positive') return false;
        if (optResult === 'negative' && inResult !== 'negative') return false;
        if (optResult === 'pending' && inResult !== 'pending') return false;
        if (optResult === 'neutral' && (inResult === 'positive' || inResult === 'negative')) return false;
      }

      // 6. relativeTime conflict (strict: never say "today" for tomorrow, never say "tomorrow" unless tomorrow!)
      const optRelTime = opt.relativeTime || 'any';
      const inRelTime = inputFacts.relativeTime || 'unknown';
      if (optRelTime !== 'any') {
        if (optRelTime === 'tomorrow' && inRelTime !== 'tomorrow') return false;
        if (optRelTime === 'today' && inRelTime !== 'unknown' && inRelTime !== 'today') return false;
        if ((optRelTime === 'past' || optRelTime === 'future') && inRelTime !== 'unknown' && optRelTime !== inRelTime) return false;
      }

      // 7. applicableDirections conflict (strict speaker-direction guard, V2.3.1)
      if (Array.isArray(opt.applicableDirections) && opt.applicableDirections.length > 0 && inputFacts.conversationDirection) {
        if (!opt.applicableDirections.includes(inputFacts.conversationDirection)) return false;
      }

      // 8. mealType conflict (breakfast vs lunch vs dinner vs supper, V2.3.1)
      const optMeal = opt.mealType || 'any';
      const inMeal = inputFacts.mealType || 'unknown';
      if (optMeal !== 'any') {
        if (inMeal !== 'unknown' && optMeal !== inMeal) return false;
      }

      // 9. timeOfDay conflict (morning vs afternoon vs evening vs night, V2.3.1)
      const optTod = opt.timeOfDay || 'any';
      const inTod = inputFacts.timeOfDay || 'unknown';
      if (optTod !== 'any') {
        if (inTod !== 'unknown' && optTod !== inTod) return false;
      }

      // 10. polarity conflict
      if (opt.polarity === 'affirmative' && inputFacts.polarity === 'negative' && (opt.excludes?.includes('cancelled') || optResult === 'positive')) {
        return false;
      }

      return true;
    }

    function computeDynamicScenarioFit(opt, inputFacts, rawNorm) {
      let fit = 52;
      if (!inputFacts) return 75;
      const inFacts = inputFacts.facts;

      // Subject alignment (+22 exact, +12 family-compatible, +4 generic)
      if (opt.subject && opt.subject !== 'any') {
        if (opt.subject === inputFacts.subject) fit += 22;
        else if (opt.subject === 'family' && (inputFacts.subject === 'father' || inputFacts.subject === 'mother')) fit += 12;
      } else {
        fit += 4;
      }

      // Specific required facts matched (+28 for 1, +38 for 2+; +18 extra for compound_*/invite_* match); low-assumption bonus (+10) when input has sparse facts
      if (opt.requires && opt.requires.length) {
        const matchedList = opt.requires.filter(r => inFacts.has(r));
        const hasSpecific = matchedList.some(r => /^(?:compound_|invite_|ask_home_|ask_busy_)/.test(String(r)));
        fit += Math.min(48, (matchedList.length === 1 ? 28 : matchedList.length * 22) + (hasSpecific ? 18 : 0));
      } else if (inFacts.size <= 2) {
        fit += 10;
      }

      // eventState / resultState / relativeTime / mealType / timeOfDay exact alignment bonuses
      const optEvent = normalizeEventState(opt.eventState || opt.timeState || 'any');
      if (optEvent !== 'any' && optEvent === inputFacts.eventState) fit += 14;
      if (opt.resultState && opt.resultState !== 'any' && opt.resultState === inputFacts.resultState) fit += 18;
      if (opt.relativeTime && opt.relativeTime !== 'any' && opt.relativeTime === inputFacts.relativeTime) fit += 12;
      if (opt.mealType && opt.mealType !== 'any' && opt.mealType === inputFacts.mealType) fit += 16;
      if (opt.timeOfDay && opt.timeOfDay !== 'any' && opt.timeOfDay === inputFacts.timeOfDay) fit += 10;
      else if (inputFacts.timeOfDay === 'unknown' && (!opt.timeOfDay || opt.timeOfDay === 'any')) fit += 6;

      // Lexical / situation overlap with actual input tokens (up to +10)
      if (rawNorm && opt._searchBlob) {
        const words = inputFacts.words || [];
        let overlap = 0;
        for (const w of words) {
          if (w.length >= 2 && opt._searchBlob.includes(w)) overlap++;
        }
        fit += Math.min(10, overlap * 3);
      }

      return clamp(fit, 0, 100);
    }

    function computeTargetSweetSpot(prefs, sceneType) {
      const stage = String(prefs?.stage || 1);
      const pers = prefs?.personality || 'unknown';
      const goal = prefs?.goal || 'auto';

      const baseRange = scoring.stageSweetSpot?.[stage] || [30, 50];
      const pAdj = scoring.personalityAdjust?.[pers] || { surpriseDelta: 0, warmthWeight: 1 };
      const gAdj = scoring.goalAdjust?.[goal] || { surpriseDelta: 0 };

      let lo = clamp(baseRange[0] + (pAdj.surpriseDelta || 0) + (gAdj.surpriseDelta || 0), 0, 95);
      let hi = clamp(baseRange[1] + (pAdj.surpriseDelta || 0) + (gAdj.surpriseDelta || 0), lo + 10, 100);

      const sceneRange = sceneType ? scoring.sceneSweetSpot?.[sceneType] : null;
      const isSensitive = Boolean(sceneType && (scoring.sensitiveSceneTypes || []).includes(sceneType));

      if (sceneRange) {
        if (isSensitive || scoring.scenePriorityOverProfile) {
          const interLo = Math.max(lo, sceneRange[0]);
          const interHi = Math.min(hi, sceneRange[1]);
          if (!isSensitive && interHi - interLo >= 10) {
            lo = interLo;
            hi = interHi;
          } else {
            lo = sceneRange[0];
            hi = sceneRange[1];
          }
        }
      }

      return { lo, hi, isSensitive, warmthWeight: pAdj.warmthWeight || 1.0 };
    }

    function scoreSurprise(val, lo, hi) {
      if (val >= lo && val <= hi) {
        const mid = (lo + hi) / 2;
        const half = Math.max(1, (hi - lo) / 2);
        return 100 - (Math.abs(val - mid) / half) * 6;
      }
      const dist = val < lo ? (lo - val) : (val - hi);
      return Math.max(0, 86 - dist * 3.0);
    }

    function scoreCandidate(opt, prefs, ctx) {
      const weights = scoring.weights || { scenario: 0.30, reward: 0.25, surprise: 0.20, profile: 0.15, engagement: 0.10 };
      const stage = Number(prefs?.stage) || 1;
      const pers = prefs?.personality || 'unknown';
      const goal = prefs?.goal || 'auto';
      const pAdj = scoring.personalityAdjust?.[pers] || {};
      const gAdj = scoring.goalAdjust?.[goal] || {};
      const target = ctx.target;

      // 1. Dynamic scenario fit (30%)
      const scenarioScore = computeDynamicScenarioFit(opt, ctx.inputFacts, ctx.rawNorm);

      // 2. Psychological reward match (25%)
      const targetRewards = ctx.targetRewards || [];
      let rewardScore = 62;
      if (targetRewards.length && Array.isArray(opt.reward)) {
        const matched = opt.reward.filter(r => targetRewards.includes(r)).length;
        rewardScore = matched > 0 ? Math.min(100, 72 + matched * 18) : 48;
      }
      if (target.warmthWeight > 1.0) {
        rewardScore = Math.min(100, rewardScore * 0.62 + (opt.warmth || 70) * 0.38 * Math.min(1.2, target.warmthWeight));
      }

      // 3. Surprise sweet-spot bell-curve (20% — can be ablated via ctx.disableSurprise)
      const surpriseScore = ctx.disableSurprise ? 0 : scoreSurprise(opt.surprise ?? 45, target.lo, target.hi);
      const surpriseWeight = ctx.disableSurprise ? 0 : weights.surprise;

      // 4. Stage + personality + goal profile match (15%)
      let profileScore = 66;
      if (stage >= 3 && opt.stageMin === stage) profileScore += 18;
      else if (stage === 2 && opt.stageMin === 2) profileScore += 8;

      if (!target.isSensitive && goal !== 'auto') {
        const gRew = (gAdj.rewards || []).some(r => (opt.reward || []).includes(r));
        const gTech = (gAdj.techniques || []).some(t => (opt.technique || []).includes(t));
        if (gRew) profileScore += 12;
        if (gTech) profileScore += 12;
      }
      if (pers !== 'unknown') {
        const pRew = (pAdj.rewards || []).some(r => (opt.reward || []).includes(r));
        const pTech = (pAdj.techniques || []).some(t => (opt.technique || []).includes(t));
        if (pRew) profileScore += 8;
        if (pTech) profileScore += 8;
      }
      profileScore = Math.min(100, profileScore);

      // 5. Engagement potential (10%)
      const engagementScore = clamp(opt.engagement ?? 75, 0, 100);

      const total = (
        scenarioScore * weights.scenario +
        rewardScore * weights.reward +
        surpriseScore * surpriseWeight +
        profileScore * weights.profile +
        engagementScore * weights.engagement
      );
      return { total, scenarioScore, surpriseScore };
    }

    function filterAndRank(options, prefs, ctx) {
      const tFilter0 = performance.now();
      const stage = Number(prefs?.stage) || 1;
      const minClarity = scoring.hardFilters?.minClarity ?? 55;
      const maxSensSurprise = scoring.hardFilters?.maxSurpriseOnSensitive ?? 40;
      const sceneType = ctx?.sceneType || 'daily';
      const target = computeTargetSweetSpot(prefs, sceneType);
      const isSensitive = Boolean(ctx?.safety || target.isSensitive);
      const isBoundary = Boolean((scoring.boundarySceneTypes || []).includes(sceneType));

      const seen = new Set();
      const filtered = [];
      let factRejected = 0;

      for (const opt of options) {
        if (!opt || !opt.id) continue;
        const isAdviceLike = opt.contentType === 'advice' || opt.contentType === 'noReply';
        if (isAdviceLike ? !opt.adviceText : !opt.primary) continue;
        if (seen.has(opt.id)) continue;
        if (opt.stageMin > stage) continue;
        if ((opt.clarity ?? 90) < minClarity) continue;
        if (isSensitive && scoring.hardFilters?.forbidFunOnSensitive) {
          if (opt.direction === 'fun' || (opt.surprise ?? 0) > maxSensSurprise) continue;
          if ((opt.technique || []).some(t => t === 'teasing' || t === 'exaggeration' || t === 'flirting')) continue;
        }
        // Layer-1 Hard Factual Filter (cannot be offset by high scores)
        if (!passesFactFilter(opt, ctx?.inputFacts)) {
          factRejected++;
          continue;
        }
        seen.add(opt.id);
        filtered.push(opt);
      }
      const filterMs = performance.now() - tFilter0;

      const tRank0 = performance.now();
      const enriched = filtered.map(opt => {
        const sc = scoreCandidate(opt, prefs, {
          target: { ...target, isSensitive },
          targetRewards: ctx?.targetRewards || [],
          inputFacts: ctx?.inputFacts,
          rawNorm: ctx?.rawNorm,
          disableSurprise: Boolean(ctx?.disableSurprise)
        });
        const boundaryBoost = (isBoundary && opt.contentType === 'noReply') ? 15 : 0;
        const inFacts = ctx?.inputFacts?.facts;
        const hasSpecificReqMatch = Boolean(
          inFacts && opt.requires && opt.requires.some(r => inFacts.has(r) && /^(?:compound_|invite_|ask_home_|ask_busy_|partner_|asked_)/.test(String(r)))
        );
        return {
          ...opt,
          _hasSpecificReqMatch: hasSpecificReqMatch,
          _score: sc.total + boundaryBoost,
          _scenarioFit: sc.scenarioScore,
          _inSweetSpot: (opt.surprise ?? 45) >= target.lo && (opt.surprise ?? 45) <= target.hi
        };
      });

      enriched.sort((a, b) => (Number(b._hasSpecificReqMatch) - Number(a._hasSpecificReqMatch)) || (b._score - a._score) || String(a.id).localeCompare(String(b.id)));
      const rankMs = performance.now() - tRank0;

      return { ranked: enriched, isSensitive, isBoundary, target, factRejected, filterMs, rankMs };
    }

    function selectDiverseBatch(ranked, seenSet, prefs, ctx, batchSize = 3) {
      const unseen = ranked.filter(o => !seenSet.has(o.id));
      if (!unseen.length) return { batch: [], remaining: 0 };

      const isSensitive = Boolean(ctx?.isSensitive);
      const isBoundary = Boolean(ctx?.isBoundary);
      const sceneType = ctx?.sceneType || 'daily';
      const goal = prefs?.goal || 'auto';
      const target = ctx?.target || computeTargetSweetSpot(prefs, sceneType);
      const maxQuestions = (isSensitive || sceneType === 'tired') ? 1 : 2;

      // Lightweight freshness / rotation state (V2.3)
      const rot = ctx?.rotation || null;
      const shownSet = new Set(Array.isArray(rot?.shownIds) ? rot.shownIds.slice(-50) : []);
      const copiedSet = new Set(Array.isArray(rot?.copiedIds) ? rot.copiedIds.slice(-30) : []);
      const dislikedSet = new Set(Array.isArray(rot?.dislikedIds) ? rot.dislikedIds : []);
      const scoreGap = Number(rot?.scoreGap ?? 5);
      const rng = (rot && rot.seed !== undefined && rot.seed !== null)
        ? createSeededRandom(rot.seed)
        : (rot?.enableRandom ? Math.random : null);

      let slotOrder;
      if (isBoundary) {
        slotOrder = ['respect', 'space', 'gentle_close'];
      } else if (isSensitive) {
        slotOrder = ['understanding', 'accompany', 'support'];
      } else {
        slotOrder = scoring.goalAdjust?.[goal]?.directionOrder || ['natural', 'fun', 'heartfelt'];
      }

      const chosen = [];
      const chosenIds = new Set();
      const usedOpenings = new Set();
      const usedTechniques = new Set();
      const usedRewards = new Set();
      const usedIntentKeys = new Set();
      const chosenTokenSets = [];
      let questionCount = 0;

      function pickForDirection(dirName) {
        const dirSpec = scoring.directionSpecs?.[dirName] || {};
        const eligibleRaw = unseen.filter(cand => !chosenIds.has(cand.id));
        const specificPool = eligibleRaw.filter(cand => cand._hasSpecificReqMatch);
        const eligibleAll = specificPool.length ? specificPool : eligibleRaw;
        const hasNonQAll = eligibleAll.some(u => !isQuestionText(u.primary) && !isQuestionText(u.secondary));
        const qFiltered = eligibleAll.filter(cand => {
          const candIsQ = isQuestionText(cand.primary) || isQuestionText(cand.secondary);
          return !(candIsQ && questionCount >= maxQuestions && hasNonQAll);
        });
        const basePool = qFiltered.length ? qFiltered : eligibleAll;

        // On normal scenes, prefer exact-direction candidates for natural/heartfelt,
        // and strictly sweet-spot-first for fun (preferring fun+inSpot, then any inSpot).
        const isInSpot = c => (c.surprise ?? 45) >= target.lo && (c.surprise ?? 45) <= target.hi;
        let pool = basePool;
        if (!isSensitive && !isBoundary) {
          if (dirName === 'fun') {
            const funInSpot = basePool.filter(c => c.direction === 'fun' && isInSpot(c));
            const anyInSpot = basePool.filter(isInSpot);
            pool = funInSpot.length ? funInSpot : (anyInSpot.length ? anyInSpot : basePool);
          } else if (dirName === 'natural' || dirName === 'heartfelt') {
            const exactDirPool = basePool.filter(c => c.direction === dirName);
            pool = exactDirPool.length ? exactDirPool : basePool;
          }
        }
        if (dislikedSet.size > 0 && pool.length > 0 && pool.every(c => dislikedSet.has(c.id))) {
          const nonDislikedBase = basePool.filter(c => !dislikedSet.has(c.id));
          if (nonDislikedBase.length > 0) pool = nonDislikedBase;
        }

        const scored = [];
        for (const cand of pool) {
          let adj = cand._score || 0;

          // Sweet-spot priority: prevent direction bonus from overriding sweet-spot accuracy!
          const inSpot = isInSpot(cand);
          if (dirName === 'fun') {
            if (inSpot) adj += 26;
            else adj -= 12;
          } else if (inSpot) {
            adj += 8;
          }

          // Direction alignment
          if (cand.direction === dirName) adj += 18;
          else if (dirSpec.preferredTechniques?.some(t => (cand.technique || []).includes(t))) adj += 7;

          // Diversity bonus for new technique / new reward
          if ((cand.technique || []).some(t => !usedTechniques.has(t))) adj += 9;
          if ((cand.reward || []).some(r => !usedRewards.has(r))) adj += 5;

          // Penalize duplicate opening prefix in same 3-card batch
          const openKey = getOpeningKey(cand.primary);
          if (openKey && usedOpenings.has(openKey)) adj -= 24;

          // Semantic intent & synonym-level deduplication (V2.5)
          const intentKey = getSemanticIntentKey(cand.primary, cand.secondary);
          if (intentKey && usedIntentKeys.has(intentKey)) adj -= 28;
          if (chosenTokenSets.length > 0) {
            const cTokens = tokenSet(cand.primary || cand.secondary);
            for (const prev of chosenTokenSets) {
              if (overlapRatio(cTokens, prev) >= 0.65) {
                adj -= 30;
                break;
              }
            }
          }

          // Freshness / rotation penalties (never overrides hard filters or sensitive rules)
          if (rot) {
            if (shownSet.has(cand.id)) adj -= 4;
            if (copiedSet.has(cand.id)) adj -= 8;
            if (dislikedSet.has(cand.id)) adj -= 48;
          }

          scored.push({ cand, adj });
        }

        scored.sort((a, b) => (b.adj - a.adj) || String(a.cand.id).localeCompare(String(b.cand.id)));
        if (!scored.length) return null;

        // Mild random selection among top candidates within `scoreGap` (default <= 5 points)
        if (rng && scored.length > 1) {
          const topAdj = scored[0].adj;
          const nearBand = scored.filter(s => (topAdj - s.adj) <= scoreGap && !dislikedSet.has(s.cand.id));
          if (nearBand.length > 1) {
            const idx = Math.floor(rng() * nearBand.length);
            return nearBand[idx].cand;
          }
        }
        return scored[0].cand;
      }

      for (let i = 0; i < Math.min(batchSize, unseen.length); i++) {
        const targetDir = slotOrder[i] || slotOrder[0];
        const picked = pickForDirection(targetDir);
        if (!picked) break;
        chosen.push({
          ...picked,
          displayDirection: isBoundary || isSensitive
            ? (picked.direction || targetDir)
            : (['natural', 'fun', 'heartfelt'].includes(picked.direction) ? picked.direction : targetDir)
        });
        chosenIds.add(picked.id);
        if (isQuestionText(picked.primary) || isQuestionText(picked.secondary)) questionCount++;
        const ok = getOpeningKey(picked.primary);
        if (ok) usedOpenings.add(ok);
        const ik = getSemanticIntentKey(picked.primary, picked.secondary);
        if (ik) usedIntentKeys.add(ik);
        chosenTokenSets.push(tokenSet(picked.primary || picked.secondary));
        for (const t of (picked.technique || [])) usedTechniques.add(t);
        for (const r of (picked.reward || [])) usedRewards.add(r);
      }

      for (const c of chosen) seenSet.add(c.id);
      const remaining = ranked.filter(o => !seenSet.has(o.id)).length;
      return { batch: chosen, remaining };
    }

    function matchReply(rawMessage, prefs, manualTopicId, opts) {
      const tMatch0 = performance.now();
      const trimmed = String(rawMessage || '').trim();
      const normalized = normalizeForMatch(trimmed);
      const words = tokenizerFn(normalized);
      const inputFacts = trimmed ? extractFacts(trimmed, normalized, words, opts) : null;

      if (manualTopicId) {
        const idx = topicById.get(manualTopicId);
        if (idx !== undefined) {
          const topic = topics[idx];
          const resolved = topic.options.map(o => resolveOption(o, 'reply', topic.name)).filter(Boolean);
          const matchMs = performance.now() - tMatch0;
          const { ranked, isSensitive, isBoundary, target, factRejected, filterMs, rankMs } = filterAndRank(resolved, prefs, {
            sceneType: topic.sceneType || 'daily',
            safety: Boolean(topic.safety),
            targetRewards: topic.targetRewards || [],
            inputFacts,
            rawNorm: normalized,
            disableSurprise: Boolean(opts?.disableSurprise)
          });
          return {
            status: 'matched',
            manual: true,
            confidence: 'high',
            topic,
            facts: inputFacts,
            targetSweetSpot: target,
            safety: isSensitive,
            isBoundary,
            factRejected,
            timing: { matchMs, filterMs, rankMs },
            options: ranked
          };
        }
      }

      if (!normalized) {
        return { status: 'empty', options: [] };
      }

      if (ambiguousMap[normalized]) {
        const info = ambiguousMap[normalized];
        const suggestions = (info.suggestions || [])
          .map(id => topicById.has(id) ? topics[topicById.get(id)] : null)
          .filter(Boolean);
        return {
          status: 'ambiguous',
          reason: info.reason,
          suggestions,
          facts: inputFacts,
          options: []
        };
      }

      const hasQuestionPunc = qPunc.some(p => trimmed.includes(p));
      const hasSecondPerson = words.some(w => qSecondTokens.has(w)) || qSecondChars.some(c => trimmed.includes(c));
      const hasFirstPerson = words.some(w => qFirstTokens.has(w)) || qFirstChars.some(c => trimmed.includes(c));
      const endsWithQuestion = (words.length > 0 && qEndTokens.has(words[words.length - 1])) ||
        qEndChars.some(c => trimmed.replace(/[?？!！。.\s]+$/, '').endsWith(c));
      const isQuestionToUser = (hasQuestionPunc || endsWithQuestion || hasSecondPerson) && !hasFirstPerson;

      const hits = new Map();
      let sawNegatedPositive = false;

      function recordHit(idx, score, priority, specificity, isNegKey) {
        if (idx === undefined || idx < 0) return;
        let finalIdx = idx;
        let finalPriority = priority;
        if (isQuestionToUser && !isNegKey) {
          const tid = topics[idx]?.id;
          const mappedId = stmtToQMap[tid];
          if (mappedId && topicById.has(mappedId)) {
            finalIdx = topicById.get(mappedId);
            finalPriority = Math.max(finalPriority, topics[finalIdx].priority || 78);
          }
        }
        const prev = hits.get(finalIdx);
        if (!prev || finalPriority > prev.priority || (finalPriority === prev.priority && score > prev.score)) {
          hits.set(finalIdx, { score, priority: finalPriority, specificity, isNegKey });
        }
      }

      // 1. Pattern rules
      for (const pr of patternRules) {
        if (pr.re.test(trimmed) || pr.re.test(normalized)) {
          const idx = topicById.get(pr.targetTopicId);
          if (idx !== undefined) recordHit(idx, pr.score, pr.priority, 3, false);
        }
      }

      // 2. Word n-gram lookup
      for (let i = 0; i < words.length; i++) {
        let phrase = '';
        const limit = Math.min(maxWordKeyLen, words.length - i);
        for (let n = 1; n <= limit; n++) {
          phrase = n === 1 ? words[i] : `${phrase} ${words[i + n - 1]}`;
          const entries = wordKeyMap.get(phrase);
          if (!entries) continue;

          for (const entry of entries) {
            if (!entry.isNegKey) {
              const prev1 = i > 0 ? words[i - 1] : '';
              const prev2 = i > 1 ? words[i - 2] : '';
              const prev3 = i > 2 ? words[i - 3] : '';
              if (
                negWordTokens.has(prev1) ||
                (negWordTokens.has(prev2) && skipIntervening.has(prev1)) ||
                (negWordTokens.has(prev3) && skipIntervening.has(prev2) && skipIntervening.has(prev1))
              ) {
                sawNegatedPositive = true;
                continue;
              }
            }

            const tid = topics[entry.topicIdx]?.id;
            if (tid === 'tired' && hasSecondPerson && !hasFirstPerson && (words[i + n] === 'nggak' || hasQuestionPunc)) {
              const qIdx = topicById.get('ask_you_tired');
              if (qIdx !== undefined) recordHit(qIdx, 26, topics[qIdx].priority || 88, 2, false);
              continue;
            }

            const score = entry.len * 2 + entry.wordCount * 10 + entry.specificity * 6 + (entry.isNegKey ? 14 : 0);
            recordHit(entry.topicIdx, score, entry.priority, entry.specificity, entry.isNegKey);
          }
        }
      }

      // 3. Non-space script keys
      if (hasNonSpaceScript(normalized)) {
        for (let i = 0; i < scriptKeys.length; i++) {
          const entry = scriptKeys[i];
          const pos = normalized.indexOf(entry.key);
          if (pos < 0) continue;
          const prefix = normalized.slice(Math.max(0, pos - 6), pos).trim();
          if (!entry.isNegKey && negPrefixRe && negPrefixRe.test(prefix)) {
            sawNegatedPositive = true;
            continue;
          }
          const score = entry.len * 5 + entry.specificity * 6 + (entry.isNegKey ? 14 : 0);
          recordHit(entry.topicIdx, score, entry.priority, entry.specificity, entry.isNegKey);
        }
      }

      // 3b. Hard local-negation topic suppression (prevents negated event from matching affirmative topic)
      if (inputFacts) {
        if (inputFacts.facts.has('day_off') && !inputFacts.facts.has('day_shift')) {
          for (const suppressId of ['night_shift_work', 'busy', 'overtime']) {
            const sIdx = topicById.get(suppressId);
            if (sIdx !== undefined) hits.delete(sIdx);
          }
        }
        if (inputFacts.facts.has('no_night_shift')) {
          const nsIdx = topicById.get('night_shift_work');
          if (nsIdx !== undefined) hits.delete(nsIdx);
        }
        if (inputFacts.facts.has('day_shift') && inputFacts.facts.has('no_night_shift')) {
          for (const suppressId of ['did_nothing', 'night_shift_work']) {
            const sIdx = topicById.get(suppressId);
            if (sIdx !== undefined) hits.delete(sIdx);
          }
        }
        if (inputFacts.facts.has('friday_tomorrow_off')) {
          const dIdx = topicById.get('did_nothing');
          if (dIdx !== undefined) hits.delete(dIdx);
        }
        if (inputFacts.facts.has('not_sleep_yet') || inputFacts.facts.has('cancelled_sleep')) {
          const bIdx = topicById.get('bedtime');
          if (bIdx !== undefined) hits.delete(bIdx);
        }
        if (inputFacts.facts.has('night_shift_done')) {
          const nsIdx = topicById.get('night_shift_work');
          if (nsIdx !== undefined) hits.delete(nsIdx);
        }
        if (inputFacts.facts.has('dont_want_work') && !inputFacts.facts.has('monday')) {
          const mbIdx = topicById.get('monday_blues');
          if (mbIdx !== undefined) hits.delete(mbIdx);
        }
        if (inputFacts.facts.has('dont_want_eat')) {
          for (const suppressId of ['morning', 'hungry', 'ate', 'currently_eating']) {
            const sIdx = topicById.get(suppressId);
            if (sIdx !== undefined) hits.delete(sIdx);
          }
        }
        if (inputFacts.facts.has('negated_sick')) {
          const sIdx = topicById.get('sick');
          if (sIdx !== undefined) hits.delete(sIdx);
        }
        if (inputFacts.facts.has('negated_tired')) {
          const tIdx = topicById.get('tired');
          if (tIdx !== undefined) hits.delete(tIdx);
        }
        if (inputFacts.facts.has('not_home')) {
          const hIdx = topicById.get('home');
          if (hIdx !== undefined) hits.delete(hIdx);
        }
        if (inputFacts.facts.has('not_overtime')) {
          const otIdx = topicById.get('overtime');
          if (otIdx !== undefined) hits.delete(otIdx);
        }
        if (inputFacts.facts.has('not_tired')) {
          const tIdx = topicById.get('tired');
          if (tIdx !== undefined) hits.delete(tIdx);
        }
        if (inputFacts.facts.has('not_miss')) {
          const mIdx = topicById.get('missyou');
          if (mIdx !== undefined) hits.delete(mIdx);
        }
        if (inputFacts.facts.has('not_offwork')) {
          const owIdx = topicById.get('offwork');
          if (owIdx !== undefined) hits.delete(owIdx);
        }
        if (inputFacts.facts.has('not_going')) {
          const otwIdx = topicById.get('otw');
          if (otwIdx !== undefined) hits.delete(otwIdx);
        }
      }

      // 4. Compound rules
      const hitTopicIds = new Set([...hits.keys()].map(idx => topics[idx].id));
      for (const cr of (rules.compoundRules || [])) {
        if (cr.requireTopics.every(reqId => hitTopicIds.has(reqId))) {
          const targetIdx = topicById.get(cr.targetTopicId);
          if (targetIdx !== undefined) recordHit(targetIdx, 120, Math.max(92, topics[targetIdx].priority || 92), 4, false);
        }
      }

      if (!hits.size) {
        return {
          status: 'unmatched',
          negated: sawNegatedPositive,
          facts: inputFacts,
          reason: sawNegatedPositive
            ? (settings.ui?.negatedTitle || '检测到否定表达，暂不按相反情绪推荐。')
            : (settings.ui?.unmatchedTitle || '暂时没找到直接匹配的情境。'),
          options: []
        };
      }

      const rankedTopics = [...hits.entries()].sort((a, b) => {
        if (b[1].priority !== a[1].priority) return b[1].priority - a[1].priority;
        const lowA = genericLowSet.has(topics[a[0]].id) ? -1 : 0;
        const lowB = genericLowSet.has(topics[b[0]].id) ? -1 : 0;
        if (lowB !== lowA) return lowB - lowA;
        if (b[1].score !== a[1].score) return b[1].score - a[1].score;
        return b[1].specificity - a[1].specificity;
      });

      const bestEntry = rankedTopics[0];
      const bestTopic = topics[bestEntry[0]];
      const confidence = bestEntry[1].score >= 20 || bestEntry[1].priority >= 70
        ? 'high'
        : (bestEntry[1].score >= (rules.lowConfidenceThreshold || 6) ? 'medium' : 'low');

      const matchMs = performance.now() - tMatch0;
      const resolved = bestTopic.options.map(o => resolveOption(o, 'reply', bestTopic.name)).filter(Boolean);
      let { ranked, isSensitive, isBoundary, target, factRejected, filterMs, rankMs } = filterAndRank(resolved, prefs, {
        sceneType: bestTopic.sceneType || 'daily',
        safety: Boolean(bestTopic.safety),
        targetRewards: bestTopic.targetRewards || [],
        inputFacts,
        rawNorm: normalized,
        disableSurprise: Boolean(opts?.disableSurprise)
      });

      let chosenTopic = bestTopic;
      // Unified safe fallback: NEVER return status='matched' with 0 candidates!
      if (!ranked.length) {
        for (const altEntry of rankedTopics.slice(1, 5)) {
          const altTopic = topics[altEntry[0]];
          const altResolved = (altTopic.options || []).map(o => resolveOption(o, 'reply', altTopic.name)).filter(Boolean);
          const altOut = filterAndRank(altResolved, prefs, {
            sceneType: altTopic.sceneType || 'daily',
            safety: Boolean(altTopic.safety),
            targetRewards: altTopic.targetRewards || [],
            inputFacts,
            rawNorm: normalized,
            disableSurprise: Boolean(opts?.disableSurprise)
          });
          if (altOut.ranked.length > 0) {
            chosenTopic = altTopic;
            ranked = altOut.ranked;
            isSensitive = altOut.isSensitive;
            isBoundary = altOut.isBoundary;
            target = altOut.target;
            factRejected += altOut.factRejected;
            filterMs += altOut.filterMs;
            rankMs += altOut.rankMs;
            break;
          }
        }
      }

      if (!ranked.length) {
        return {
          status: 'no_applicable_candidates',
          manual: false,
          confidence: 'low',
          topic: bestTopic,
          suggestions: rankedTopics.slice(0, 6).map(e => topics[e[0]]),
          facts: inputFacts,
          targetSweetSpot: target,
          safety: isSensitive,
          isBoundary,
          factRejected,
          reason: settings.ui?.noApplicableTitle || '当前事实或关系条件下暂无适用话术，请尝试切换情境。',
          timing: { matchMs, filterMs, rankMs },
          options: []
        };
      }

      return {
        status: 'matched',
        manual: false,
        confidence,
        topic: chosenTopic,
        secondaryTopics: rankedTopics.slice(1, 3).map(e => topics[e[0]]),
        facts: inputFacts,
        targetSweetSpot: target,
        safety: isSensitive,
        isBoundary,
        factRejected,
        timing: { matchMs, filterMs, rankMs },
        options: ranked
      };
    }

    function getOpeners(scenarioId, prefs) {
      const scenarios = openers.scenarios || [];
      const scenario = scenarios.find(s => s.id === scenarioId);
      if (!scenario) return { status: 'empty', scenario: null, options: [] };

      let rawOptions = [];
      if (scenario.randomPool) {
        for (const s of scenarios) {
          if (!s.randomPool) rawOptions.push(...(s.options || []).map(o => ({ ...o, _label: s.label })));
        }
      } else {
        rawOptions = (scenario.options || []).map(o => ({ ...o, _label: scenario.label }));
      }

      const resolved = rawOptions.map(o => resolveOption(o, 'opener', o._label)).filter(Boolean);
      const { ranked, isSensitive, isBoundary, target } = filterAndRank(resolved, prefs, {
        sceneType: scenario.sceneType || 'daily',
        safety: false,
        targetRewards: scenario.targetRewards || []
      });

      return {
        status: ranked.length ? 'matched' : 'unmatched',
        scenario,
        targetSweetSpot: target,
        safety: isSensitive,
        isBoundary,
        options: ranked
      };
    }

    function matchPolish(rawInput, prefs, manualIntentId) {
      const intents = polish.intents || [];
      const trimmed = String(rawInput || '').trim();
      const normalized = normalizeForMatch(trimmed);

      if (manualIntentId) {
        const intent = intents.find(it => it.id === manualIntentId);
        if (intent) {
          const resolved = (intent.options || []).map(o => resolveOption(o, 'polish', intent.label)).filter(Boolean);
          const { ranked, isSensitive, isBoundary, target } = filterAndRank(resolved, prefs, {
            sceneType: intent.sceneType || 'daily',
            safety: Boolean(intent.safety),
            targetRewards: intent.targetRewards || []
          });
          return { status: 'matched', manual: true, intent, targetSweetSpot: target, safety: isSensitive, isBoundary, options: ranked };
        }
      }

      if (!normalized) return { status: 'empty', options: [] };

      let bestIntent = null;
      let bestScore = 0;

      for (const entry of polishEntries) {
        for (const nk of entry.normKeys) {
          if (normalized === nk) {
            const score = nk.length * 4 + 30;
            if (score > bestScore) { bestScore = score; bestIntent = entry.intent; }
          } else if (normalized.includes(nk)) {
            const score = nk.length * 2 + (nk.split(' ').length > 1 ? 6 : 0);
            if (score > bestScore) { bestScore = score; bestIntent = entry.intent; }
          }
        }
      }

      if (!bestIntent) {
        return {
          status: 'unmatched',
          reason: settings.ui?.polishUnmatchedTitle || '暂时没找到贴切说法',
          suggestedIntents: intents,
          options: []
        };
      }

      const resolved = (bestIntent.options || []).map(o => resolveOption(o, 'polish', bestIntent.label)).filter(Boolean);
      const { ranked, isSensitive, isBoundary, target } = filterAndRank(resolved, prefs, {
        sceneType: bestIntent.sceneType || 'daily',
        safety: Boolean(bestIntent.safety),
        targetRewards: bestIntent.targetRewards || []
      });

      return {
        status: 'matched',
        manual: false,
        intent: bestIntent,
        targetSweetSpot: target,
        safety: isSensitive,
        isBoundary,
        options: ranked
      };
    }

    function searchPhrases(query, opts) {
      const terms = normalizeBase(String(query || '').trim()).split(/\s+/).filter(Boolean);
      const catId = opts?.categoryId || '';
      const stageMin = Number(opts?.stageMin || 0);
      const out = [];
      for (const p of phraseMap.values()) {
        if (catId && p.categoryId !== catId) continue;
        if (stageMin && p.stageMin !== stageMin) continue;
        if (terms.length && !terms.every(t => p._searchBlob.includes(t))) continue;
        out.push(p);
      }
      return out;
    }

    return {
      settings,
      rules,
      scoring,
      phraseMap,
      normalizeBase,
      normalizeForMatch,
      extractFacts,
      resolveTextFields: obj => resolveTextFields(obj, settings),
      computeTargetSweetSpot,
      selectDiverseBatch,
      matchReply,
      getOpeners,
      matchPolish,
      searchPhrases
    };
  }

  return {
    registerTokenizer,
    resolveTextFields,
    createEngine
  };
});
