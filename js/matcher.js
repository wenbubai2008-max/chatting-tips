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

  function getOpeningKey(text) {
    const clean = String(text || '').trim().toLowerCase().replace(/^[^\p{L}\p{N}]+/gu, '');
    if (!clean) return '';
    if (hasNonSpaceScript(clean)) return clean.slice(0, 4);
    return clean.split(/\s+/).slice(0, 2).join(' ');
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

    // Pre-compile regexes once (zero re-compilation per query)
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

    // Build phraseMap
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
        qualityScore: p.qualityScore ?? 88
      });
    }

    // Pre-compile topic index for O(tokens) fast lookup
    const topicById = new Map();
    const wordKeyMap = new Map(); // normKey -> [{ topicIdx, wordCount, isNegKey, priority, specificity }]
    const scriptKeys = [];        // non-space script keys (zh/th/ja)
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
          scriptKeys.push({
            key: nk,
            topicIdx: idx,
            len: nk.length,
            isNegKey,
            priority,
            specificity
          });
        } else {
          const wc = nk.split(' ').length;
          if (wc > maxWordKeyLen) maxWordKeyLen = Math.min(wc, 7);
          let arr = wordKeyMap.get(nk);
          if (!arr) { arr = []; wordKeyMap.set(nk, arr); }
          arr.push({
            topicIdx: idx,
            len: nk.length,
            wordCount: wc,
            isNegKey,
            priority,
            specificity
          });
        }
      }
    });

    // Pre-compile polish intent index
    const polishEntries = [];
    for (const intent of (polish.intents || [])) {
      const normKeys = (intent.keys || [])
        .map(k => normalizeForMatch(k))
        .filter(Boolean);
      polishEntries.push({ intent, normKeys });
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
          technique: option.technique || base.technique
        };
      }
      const tf = resolveTextFields(option, settings);
      const fuText = option.followUp ? resolveTextFields(option.followUp, settings) : { primary: '', secondary: '' };
      return {
        id: option.optionId || option.id,
        ref: null,
        sourceType: sourceType || 'recommend',
        sourceLabel: sourceLabel || '',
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
        technique: Array.isArray(option.technique) ? option.technique : ['detail']
      };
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
          // If ranges overlap, tighten within scene range; if conflict, scene range wins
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
        return 100 - (Math.abs(val - mid) / half) * 8;
      }
      const dist = val < lo ? (lo - val) : (val - hi);
      return Math.max(0, 92 - dist * 2.6);
    }

    function scoreCandidate(opt, prefs, ctx) {
      const weights = scoring.weights || { scenario: 0.30, reward: 0.25, surprise: 0.20, profile: 0.15, engagement: 0.10 };
      const stage = Number(prefs?.stage) || 1;
      const pers = prefs?.personality || 'unknown';
      const goal = prefs?.goal || 'auto';
      const pAdj = scoring.personalityAdjust?.[pers] || {};
      const gAdj = scoring.goalAdjust?.[goal] || {};
      const target = ctx.target;

      // 1. Scenario fit (30%)
      const scenarioScore = opt.scenarioFit != null ? opt.scenarioFit : (opt.ref ? 92 : 95);

      // 2. Psychological reward match (25%)
      const targetRewards = ctx.targetRewards || [];
      let rewardScore = 65;
      if (targetRewards.length && Array.isArray(opt.reward)) {
        const matched = opt.reward.filter(r => targetRewards.includes(r)).length;
        rewardScore = matched > 0 ? Math.min(100, 72 + matched * 18) : 50;
      }
      // Emotional personality boosts warmth inside reward/empathy dimension
      if (target.warmthWeight > 1.0) {
        rewardScore = Math.min(100, rewardScore * 0.65 + (opt.warmth || 70) * 0.35 * Math.min(1.2, target.warmthWeight));
      }

      // 3. Surprise sweet-spot bell-curve (20%)
      const surpriseScore = scoreSurprise(opt.surprise ?? 45, target.lo, target.hi);

      // 4. Stage + personality + goal profile match (15%)
      let profileScore = 68;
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

      return (
        scenarioScore * weights.scenario +
        rewardScore * weights.reward +
        surpriseScore * weights.surprise +
        profileScore * weights.profile +
        engagementScore * weights.engagement
      );
    }

    function filterAndRank(options, prefs, ctx) {
      const stage = Number(prefs?.stage) || 1;
      const minClarity = scoring.hardFilters?.minClarity ?? 55;
      const maxSensSurprise = scoring.hardFilters?.maxSurpriseOnSensitive ?? 40;
      const sceneType = ctx?.sceneType || 'daily';
      const target = computeTargetSweetSpot(prefs, sceneType);
      const isSensitive = Boolean(ctx?.safety || target.isSensitive);
      const isBoundary = Boolean((scoring.boundarySceneTypes || []).includes(sceneType));

      const seen = new Set();
      const filtered = [];
      for (const opt of options) {
        if (!opt || !opt.id || !opt.primary) continue;
        if (seen.has(opt.id)) continue;
        // Hard priority filters (cannot be offset by other scores)
        if (opt.stageMin > stage) continue;
        if ((opt.clarity ?? 90) < minClarity) continue;
        if (isSensitive && scoring.hardFilters?.forbidFunOnSensitive) {
          if (opt.direction === 'fun' || (opt.surprise ?? 0) > maxSensSurprise) continue;
          if ((opt.technique || []).some(t => t === 'teasing' || t === 'exaggeration' || t === 'flirting')) continue;
        }
        seen.add(opt.id);
        filtered.push(opt);
      }

      const enriched = filtered.map(opt => ({
        ...opt,
        _score: scoreCandidate(opt, prefs, {
          target: { ...target, isSensitive },
          targetRewards: ctx?.targetRewards || []
        })
      }));

      // Deterministic reproducible sort: score desc, then stable ID asc
      enriched.sort((a, b) => (b._score - a._score) || String(a.id).localeCompare(String(b.id)));
      return { ranked: enriched, isSensitive, isBoundary, target };
    }

    function selectDiverseBatch(ranked, seenSet, prefs, ctx, batchSize = 3) {
      const unseen = ranked.filter(o => !seenSet.has(o.id));
      if (!unseen.length) return { batch: [], remaining: 0 };

      const isSensitive = Boolean(ctx?.isSensitive);
      const isBoundary = Boolean(ctx?.isBoundary);
      const goal = prefs?.goal || 'auto';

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

      function pickForDirection(dirName) {
        const dirSpec = scoring.directionSpecs?.[dirName] || {};
        let best = null;
        let bestAdj = -Infinity;

        for (const cand of unseen) {
          if (chosenIds.has(cand.id)) continue;
          let adj = cand._score || 0;

          // Strong preference for matching direction slot
          if (cand.direction === dirName) adj += 32;
          else if (dirSpec.preferredTechniques?.some(t => (cand.technique || []).includes(t))) adj += 10;

          // Diversity bonus for new technique / new reward
          if ((cand.technique || []).some(t => !usedTechniques.has(t))) adj += 8;
          if ((cand.reward || []).some(r => !usedRewards.has(r))) adj += 6;

          // Penalize duplicate opening prefix in same 3-card batch
          const openKey = getOpeningKey(cand.primary);
          if (openKey && usedOpenings.has(openKey)) adj -= 22;

          if (adj > bestAdj || (adj === bestAdj && best && String(cand.id) < String(best.id))) {
            bestAdj = adj;
            best = cand;
          }
        }
        return best;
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
        const ok = getOpeningKey(picked.primary);
        if (ok) usedOpenings.add(ok);
        for (const t of (picked.technique || [])) usedTechniques.add(t);
        for (const r of (picked.reward || [])) usedRewards.add(r);
      }

      for (const c of chosen) seenSet.add(c.id);
      const remaining = ranked.filter(o => !seenSet.has(o.id)).length;
      return { batch: chosen, remaining };
    }

    function matchReply(rawMessage, prefs, manualTopicId) {
      const trimmed = String(rawMessage || '').trim();
      const normalized = normalizeForMatch(trimmed);

      if (manualTopicId) {
        const idx = topicById.get(manualTopicId);
        if (idx !== undefined) {
          const topic = topics[idx];
          const resolved = topic.options.map(o => resolveOption(o, 'reply', topic.name)).filter(Boolean);
          const { ranked, isSensitive, isBoundary } = filterAndRank(resolved, prefs, {
            sceneType: topic.sceneType || 'daily',
            safety: Boolean(topic.safety),
            targetRewards: topic.targetRewards || []
          });
          return {
            status: 'matched',
            manual: true,
            confidence: 'high',
            topic,
            safety: isSensitive,
            isBoundary,
            options: ranked
          };
        }
      }

      if (!normalized) {
        return { status: 'empty', options: [] };
      }

      // Check ambiguous short inputs first
      if (ambiguousMap[normalized]) {
        const info = ambiguousMap[normalized];
        const suggestions = (info.suggestions || [])
          .map(id => topicById.has(id) ? topics[topicById.get(id)] : null)
          .filter(Boolean);
        return {
          status: 'ambiguous',
          reason: info.reason,
          suggestions,
          options: []
        };
      }

      const words = tokenizerFn(normalized);
      const hasQuestionPunc = qPunc.some(p => trimmed.includes(p));
      const hasSecondPerson = words.some(w => qSecondTokens.has(w)) || qSecondChars.some(c => trimmed.includes(c));
      const hasFirstPerson = words.some(w => qFirstTokens.has(w)) || qFirstChars.some(c => trimmed.includes(c));
      const endsWithQuestion = (words.length > 0 && qEndTokens.has(words[words.length - 1])) ||
        qEndChars.some(c => trimmed.replace(/[?？!！。.\s]+$/, '').endsWith(c));
      const isQuestionToUser = (hasQuestionPunc || endsWithQuestion || hasSecondPerson) && !hasFirstPerson;

      const hits = new Map(); // topicIdx -> { score, priority, specificity, isNegKey }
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

      // 1. Pattern rules (numbers, currency bargains, family illness, etc.)
      for (const pr of patternRules) {
        if (pr.re.test(trimmed) || pr.re.test(normalized)) {
          const idx = topicById.get(pr.targetTopicId);
          if (idx !== undefined) {
            recordHit(idx, pr.score, pr.priority, 3, false);
          }
        }
      }

      // 2. Word n-gram exact lookup (O(words * maxWordKeyLen))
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

            // Guard: "kamu capek nggak" asks about user, not sender being tired
            const tid = topics[entry.topicIdx]?.id;
            if (tid === 'tired' && hasSecondPerson && !hasFirstPerson && (words[i + n] === 'nggak' || hasQuestionPunc)) {
              const qIdx = topicById.get('ask_you_tired');
              if (qIdx !== undefined) {
                recordHit(qIdx, 26, topics[qIdx].priority || 78, 2, false);
              }
              continue;
            }

            const score = entry.len * 2 + entry.wordCount * 10 + entry.specificity * 6 + (entry.isNegKey ? 14 : 0);
            recordHit(entry.topicIdx, score, entry.priority, entry.specificity, entry.isNegKey);
          }
        }
      }

      // 3. Non-space script keys (Chinese / Thai / Japanese)
      if (hasNonSpaceScript(normalized)) {
        for (let i = 0; i < scriptKeys.length; i++) {
          const entry = scriptKeys[i];
          const pos = normalized.indexOf(entry.key);
          if (pos < 0) continue;
          const prefix = normalized.slice(0, pos).trim();
          if (!entry.isNegKey && negPrefixRe && negPrefixRe.test(prefix)) {
            sawNegatedPositive = true;
            continue;
          }
          const score = entry.len * 5 + entry.specificity * 6 + (entry.isNegKey ? 14 : 0);
          recordHit(entry.topicIdx, score, entry.priority, entry.specificity, entry.isNegKey);
        }
      }

      // 4. Compound multi-intent rules (e.g., tired + insomnia -> tired_insomnia)
      const hitTopicIds = new Set([...hits.keys()].map(idx => topics[idx].id));
      for (const cr of (rules.compoundRules || [])) {
        if (cr.requireTopics.every(reqId => hitTopicIds.has(reqId))) {
          const targetIdx = topicById.get(cr.targetTopicId);
          if (targetIdx !== undefined) {
            recordHit(targetIdx, 120, Math.max(92, topics[targetIdx].priority || 92), 4, false);
          }
        }
      }

      if (!hits.size) {
        return {
          status: 'unmatched',
          negated: sawNegatedPositive,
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

      const resolved = bestTopic.options.map(o => resolveOption(o, 'reply', bestTopic.name)).filter(Boolean);
      const { ranked, isSensitive, isBoundary } = filterAndRank(resolved, prefs, {
        sceneType: bestTopic.sceneType || 'daily',
        safety: Boolean(bestTopic.safety),
        targetRewards: bestTopic.targetRewards || []
      });

      return {
        status: 'matched',
        manual: false,
        confidence,
        topic: bestTopic,
        secondaryTopics: rankedTopics.slice(1, 3).map(e => topics[e[0]]),
        safety: isSensitive,
        isBoundary,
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
      const { ranked, isSensitive, isBoundary } = filterAndRank(resolved, prefs, {
        sceneType: scenario.sceneType || 'daily',
        safety: false,
        targetRewards: scenario.targetRewards || []
      });

      return {
        status: ranked.length ? 'matched' : 'unmatched',
        scenario,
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
          const { ranked, isSensitive, isBoundary } = filterAndRank(resolved, prefs, {
            sceneType: intent.sceneType || 'daily',
            safety: Boolean(intent.safety),
            targetRewards: intent.targetRewards || []
          });
          return { status: 'matched', manual: true, intent, safety: isSensitive, isBoundary, options: ranked };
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
      const { ranked, isSensitive, isBoundary } = filterAndRank(resolved, prefs, {
        sceneType: bestIntent.sceneType || 'daily',
        safety: Boolean(bestIntent.safety),
        targetRewards: bestIntent.targetRewards || []
      });

      return {
        status: 'matched',
        manual: false,
        intent: bestIntent,
        safety: isSensitive,
        isBoundary,
        options: ranked
      };
    }

    return {
      settings,
      rules,
      scoring,
      phraseMap,
      normalizeBase,
      normalizeForMatch,
      resolveTextFields: obj => resolveTextFields(obj, settings),
      computeTargetSweetSpot,
      selectDiverseBatch,
      matchReply,
      getOpeners,
      matchPolish
    };
  }

  return {
    registerTokenizer,
    resolveTextFields,
    createEngine
  };
});
