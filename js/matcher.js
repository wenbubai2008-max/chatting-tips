(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LiaoMatcher = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STAGES = [
    { id: 1, key: 'new', label: '刚认识' },
    { id: 2, key: 'pursuing', label: '正在追求' },
    { id: 3, key: 'flirting', label: '相互暧昧' },
    { id: 4, key: 'dating', label: '已经恋爱' }
  ];

  const PERSONALITIES = [
    { id: 'unknown', label: '不了解' },
    { id: 'slow', label: '慢热' },
    { id: 'lively', label: '活泼' },
    { id: 'rational', label: '理性' },
    { id: 'emotional', label: '感性' }
  ];

  const GOALS = [
    { id: 'auto', label: '自动推荐' },
    { id: 'fun', label: '逗对方开心' },
    { id: 'care', label: '表达关心' },
    { id: 'closer', label: '拉近关系' }
  ];

  const REL_TO_LEVEL = {
    '初识': 1,
    '熟悉': 2,
    '暧昧': 3,
    '恋爱': 4
  };

  const GOAL_TONES = {
    fun: ['有趣', '轻松', '调侃', '互动', '游戏', '好奇', '庆祝'],
    care: ['体贴', '关心', '共情', '陪伴', '倾听', '暖心', '放心', '温柔', '尊重', '支持', '关怀', '安全', '理解', '站队'],
    closer: ['亲密', '暧昧', '走心', '直球', '暖心', '欣赏', '夸奖', '细节', '真诚', '怀念']
  };

  const PERSONALITY_TONES = {
    slow: ['体贴', '自然', '温和', '尊重', '倾听', '简短', '放心', '理解', '诚实'],
    lively: ['有趣', '轻松', '调侃', '互动', '游戏', '好奇', '庆祝'],
    rational: ['简短', '自然', '好奇', '认可', '坦诚', '尊重', '闲聊', '细节', '诚实', '请教'],
    emotional: ['共情', '暖心', '陪伴', '走心', '体贴', '温柔', '关怀', '支持', '站队', '欣赏', '怀念']
  };

  const SAFETY_TONES = ['尊重', '安全', '体贴', '简短', '关心', '陪伴', '倾听'];

  const ID_NEGATIONS = new Set(['nggak', 'tidak', 'bukan', 'belum', 'jangan', 'tak']);
  const ZH_NEGATION_RE = /(?:不|没|没有|别|并非|不是|不算)$/;
  const KEY_STARTS_NEG_ID = /^(?:nggak|tidak|bukan|belum|jangan|tak)\b/;
  const KEY_HAS_NEG_ZH = /^[不没别]|睡不着|不想|没吃|不舒服|没事|没关系|不方便/;

  const AMBIGUOUS_MAP = {
    udah: {
      reason: '只说「Udah（已经…）」看不出对方刚完成了什么，选一个最贴近的上文：',
      suggestions: ['ate', 'home', 'offwork', 'bedtime']
    },
    belum: {
      reason: '只说「Belum（还没有）」要结合上文接话，对方是指还没做什么？',
      suggestions: ['hungry', 'overtime', 'insomnia', 'otw']
    },
    iya: {
      reason: '对方只回了「Iya（嗯/是的）」，不同上文接法不同，请选一下：',
      suggestions: ['agree', 'fine', 'doing']
    },
    '嗯': {
      reason: '对方只回了「嗯」，先确认一下上文情境：',
      suggestions: ['agree', 'fine', 'doing']
    },
    '是啊': {
      reason: '对方回了「是啊」，如果是认同你的说法可以直接选下面情境：',
      suggestions: ['agree', 'laugh', 'doing']
    },
    ok: {
      reason: '对方只回了「OK」，请选一下刚才聊的方向：',
      suggestions: ['agree', 'fine', 'busy']
    },
    oke: {
      reason: '对方只回了「Oke」，请选一下刚才聊的方向：',
      suggestions: ['agree', 'fine', 'busy']
    },
    siap: {
      reason: '对方回了「Siap（收到/好嘞）」，请选一下贴近的情境：',
      suggestions: ['agree', 'busy', 'otw']
    },
    'nggak tahu': {
      reason: '对方说「不知道（Gatau）」，如果是在纠结选什么可以点下面情境：',
      suggestions: ['indecisive', 'fine', 'bored']
    },
    '不知道': {
      reason: '对方回了「不知道」，如果是在纠结选什么可以点下面情境：',
      suggestions: ['indecisive', 'fine', 'bored']
    }
  };

  function normalizeBase(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\b(?:gabisa|ga\s+bisa|gak\s+bisa|gk\s+bisa)\b/g, 'nggak bisa')
      .replace(/\b(?:gamau|ga\s+mau|gak\s+mau|gk\s+mau)\b/g, 'nggak mau')
      .replace(/\b(?:gaenak|ga\s+enak|gak\s+enak)\b/g, 'nggak enak')
      .replace(/\b(?:gatau|ga\s+tau|gak\s+tau|gk\s+tau|nggak\s+tau)\b/g, 'nggak tahu')
      .replace(/\b(?:gak|ga|ngga|gk|nggak|enggak|ndak|tdk)\b/g, 'nggak')
      .replace(/\b(?:uda|udh|dah|sudah)\b/g, 'udah')
      .replace(/\b(?:cape+|capek+)\b/g, 'capek')
      .replace(/\b(?:iy+a+)\b/g, 'iya')
      .replace(/\b(?:wk){1,}w?\b/g, 'wkwk')
      .replace(/\b(?:h[ai]){2,}\b/g, 'haha')
      .replace(/\b(?:pengin|ingin|pgn|pingin)\b/g, 'pengen')
      .replace(/\b(?:lg|lgi)\b/g, 'lagi')
      .replace(/\b(?:bgt|banget+)\b/g, 'banget')
      .replace(/\b(?:aq|aku+|gw|gue)\b/g, 'aku')
      .replace(/\b(?:km|kmu|lu|lo)\b/g, 'kamu')
      .replace(/\b(?:ngantuk+)\b/g, 'ngantuk')
      .replace(/\b(?:blm)\b/g, 'belum')
      .replace(/\b(?:gpp|gapapa)\b/g, 'gapapa')
      .replace(/\b(?:klo|kl|kalo)\b/g, 'kalau')
      .replace(/\b(?:skrg)\b/g, 'sekarang')
      .replace(/\b(?:knp)\b/g, 'kenapa')
      .replace(/\b(?:sm|dgn)\b/g, 'sama')
      .replace(/\b(?:tpi|tp)\b/g, 'tapi')
      .replace(/\b(?:mksh|makasi|maaci|trims|thx|tq)\b/g, 'makasih')
      .replace(/\b(?:sry|sori|maap)\b/g, 'maaf')
      .replace(/\b(?:ujan)\b/g, 'hujan')
      .replace(/\b(?:sholat|solat)\b/g, 'salat')
      .replace(/\b(?:nyampe|sampe)\b/g, 'sampai')
      .replace(/\b(?:males)\b/g, 'malas')
      .replace(/\b(?:tgl)\b/g, 'tanggal')
      .replace(/\b(?:bls|bales|respon)\b/g, 'balas')
      .replace(/\b(?:dmn|dimana)\b/g, 'di mana')
      .replace(/\b(?:gmn|bgmn)\b/g, 'gimana')
      .replace(/\b(?:smgt)\b/g, 'semangat')
      .replace(/\b(?:krn|karna)\b/g, 'karena')
      .replace(/\b(?:yg)\b/g, 'yang')
      .replace(/\b(?:jg)\b/g, 'juga')
      .replace(/\b(?:mlm)\b/g, 'malam')
      .replace(/\b(?:bsk)\b/g, 'besok');
  }

  function normalizeForMatch(str) {
    return normalizeBase(
      String(str || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
    ).replace(/\s+/g, ' ');
  }

  function resolveOption(option, phraseMap, sourceType, sourceLabel) {
    if (option.ref) {
      const base = phraseMap.get(option.ref);
      if (!base) return null;
      return {
        id: base.id,
        ref: base.id,
        sourceType: sourceType || 'library',
        sourceLabel: sourceLabel || base.cat || '',
        tone: option.tone || '自然',
        level: option.level != null ? option.level : (REL_TO_LEVEL[base.level] || 1),
        indo: base.indo,
        zh: base.zh,
        when: base.when || '',
        nextid: base.nextid || '',
        nextzh: base.nextzh || ''
      };
    }
    return {
      id: option.optionId,
      ref: null,
      sourceType: sourceType || 'recommend',
      sourceLabel: sourceLabel || '',
      tone: option.tone || '自然',
      level: option.level != null ? option.level : 1,
      indo: option.id || option.indo || '',
      zh: option.zh || '',
      when: option.followUp?.expectedReply || option.when || '',
      nextid: option.followUp?.text?.id || option.nextid || '',
      nextzh: option.followUp?.text?.zh || option.nextzh || ''
    };
  }

  function rankOptions(options, prefs, ctx) {
    const stage = Number(prefs?.stage) || 1;
    const personality = prefs?.personality || 'unknown';
    const goal = prefs?.goal || 'auto';
    const safety = Boolean(ctx?.safety);

    const eligible = options.filter(o => o && o.level <= stage);

    const scored = eligible.map((opt, idx) => {
      let score = 0;
      const tone = opt.tone || '';

      // Preserve authored default ordering as gentle baseline
      score += Math.max(0, 12 - idx) * 0.4;

      if (safety) {
        // Safety overrides fun/closer goals; always keep respectful & calm replies first
        if (SAFETY_TONES.includes(tone)) score += 10;
        if (GOAL_TONES.fun.includes(tone) || tone === '暧昧' || tone === '亲密') score -= 12;
      } else {
        // Stage affinity: when in flirting/dating stage, allow stage-specific options to surface
        if (stage === 4 && opt.level === 4) score += 6;
        else if (stage === 3 && opt.level === 3) score += 3;

        // Goal boost
        if (goal !== 'auto' && GOAL_TONES[goal]) {
          const gIdx = GOAL_TONES[goal].indexOf(tone);
          if (gIdx >= 0) score += 8 - gIdx * 0.4;
        }

        // Personality gentle tie-breaker / re-ordering
        if (personality !== 'unknown' && PERSONALITY_TONES[personality]) {
          const pIdx = PERSONALITY_TONES[personality].indexOf(tone);
          if (pIdx >= 0) score += 3.5 - pIdx * 0.25;
        }
      }

      return { opt, score, idx };
    });

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

    // Deduplicate by stable ID
    const seen = new Set();
    const result = [];
    for (const item of scored) {
      if (!seen.has(item.opt.id)) {
        seen.add(item.opt.id);
        result.push(item.opt);
      }
    }
    return result;
  }

  function buildTopicIndex(topics) {
    const keyEntries = [];
    topics.forEach((topic, index) => {
      for (const rawKey of topic.keys || []) {
        const normKey = normalizeForMatch(rawKey);
        if (!normKey) continue;
        keyEntries.push({
          key: normKey,
          topicIndex: index,
          isZh: /[\u4e00-\u9fff]/.test(normKey),
          isNegKey: KEY_STARTS_NEG_ID.test(normKey) || KEY_HAS_NEG_ZH.test(normKey),
          priority: topic.priority || 0
        });
      }
    });
    return keyEntries;
  }

  function matchReply(rawMessage, topics, phraseMap, prefs, manualTopicId) {
    const trimmed = String(rawMessage || '').trim();
    const normalized = normalizeForMatch(trimmed);

    // Manual override always works even if input is empty
    if (manualTopicId) {
      const topic = topics.find(t => t.id === manualTopicId);
      if (topic) {
        const resolved = topic.options
          .map(o => resolveOption(o, phraseMap, 'reply', topic.name))
          .filter(Boolean);
        return {
          status: 'matched',
          manual: true,
          topic,
          safety: Boolean(topic.safety),
          options: rankOptions(resolved, prefs, { safety: topic.safety })
        };
      }
    }

    if (!normalized) {
      return { status: 'empty', options: [] };
    }

    // Check ambiguous short messages first
    if (AMBIGUOUS_MAP[normalized]) {
      const info = AMBIGUOUS_MAP[normalized];
      const suggestionTopics = info.suggestions
        .map(id => topics.find(t => t.id === id))
        .filter(Boolean);
      return {
        status: 'ambiguous',
        reason: info.reason,
        suggestions: suggestionTopics,
        options: []
      };
    }

    const words = normalized.split(' ');
    const isQuestionToUser = /[?？]/.test(trimmed) || words.includes('kamu') || /你/.test(trimmed);
    const hasFirstPerson = words.includes('aku') || /我/.test(trimmed);
    const askEatIdx = topics.findIndex(t => t.id === 'ask_you_eat');
    const askWhereIdx = topics.findIndex(t => t.id === 'ask_you_where');

    const keyEntries = buildTopicIndex(topics);
    const hits = new Map(); // topicIndex -> { score, priority }
    let sawNegatedPositive = false;

    function recordHit(idx, score, priority) {
      if (idx < 0) return;
      if (isQuestionToUser && !hasFirstPerson) {
        const tid = topics[idx]?.id;
        if (tid === 'ate' && askEatIdx >= 0) {
          idx = askEatIdx;
          priority = topics[askEatIdx].priority || 78;
        } else if ((tid === 'home' || tid === 'offwork') && askWhereIdx >= 0) {
          idx = askWhereIdx;
          priority = topics[askWhereIdx].priority || 76;
        }
      }
      const prev = hits.get(idx);
      if (!prev || priority > prev.priority || (priority === prev.priority && score > prev.score)) {
        hits.set(idx, { score, priority });
      }
    }

    for (const entry of keyEntries) {
      if (entry.isZh) {
        const pos = normalized.indexOf(entry.key);
        if (pos < 0) continue;
        const prefix = normalized.slice(0, pos).trim();
        if (!entry.isNegKey && ZH_NEGATION_RE.test(prefix)) {
          sawNegatedPositive = true;
          continue;
        }
        const score = entry.key.length * 2 + (entry.isNegKey ? 6 : 0);
        recordHit(entry.topicIndex, score, entry.priority);
      } else {
        const keyWords = entry.key.split(' ');
        for (let i = 0; i <= words.length - keyWords.length; i++) {
          let match = true;
          for (let j = 0; j < keyWords.length; j++) {
            if (words[i + j] !== keyWords[j]) {
              match = false;
              break;
            }
          }
          if (!match) continue;

          // Check negation token immediately before match (or 2 words before like "aku nggak terlalu capek")
          if (!entry.isNegKey) {
            const prev1 = i > 0 ? words[i - 1] : '';
            const prev2 = i > 1 ? words[i - 2] : '';
            if (ID_NEGATIONS.has(prev1) || (ID_NEGATIONS.has(prev2) && ['terlalu', 'begitu', 'banget', 'lagi'].includes(prev1))) {
              sawNegatedPositive = true;
              continue;
            }
          }

          // Special guard: if someone asks "kamu capek nggak?" -> question about user, not sender being tired
          if (entry.key === 'capek' && words.includes('kamu') && (words[i + 1] === 'nggak' || /[?？]/.test(trimmed))) {
            continue;
          }

          const score = entry.key.length + (entry.isNegKey ? 6 : 0);
          recordHit(entry.topicIndex, score, entry.priority);
        }
      }
    }

    if (!hits.size) {
      return {
        status: 'unmatched',
        negated: sawNegatedPositive,
        reason: sawNegatedPositive
          ? '这句话包含否定词（例如“不累 / 没关系”），暂不按相反情绪推荐。请点选下方最贴近的情境，或去话术库搜关键词。'
          : '暂时没识别出明确情境。你可以直接点选下面最贴近的情境，或去话术库搜索关键词。',
        options: []
      };
    }

    const rankedTopics = [...hits.entries()].sort((a, b) => {
      if (b[1].priority !== a[1].priority) return b[1].priority - a[1].priority;
      // Avoid generic laugh/agree beating specific topics
      const nameA = topics[a[0]].id;
      const nameB = topics[b[0]].id;
      const lowA = (nameA === 'laugh' || nameA === 'agree') ? -1 : 0;
      const lowB = (nameB === 'laugh' || nameB === 'agree') ? -1 : 0;
      if (lowB !== lowA) return lowB - lowA;
      return b[1].score - a[1].score;
    });

    const bestTopic = topics[rankedTopics[0][0]];
    const resolved = bestTopic.options
      .map(o => resolveOption(o, phraseMap, 'reply', bestTopic.name))
      .filter(Boolean);

    return {
      status: 'matched',
      manual: false,
      topic: bestTopic,
      safety: Boolean(bestTopic.safety),
      options: rankOptions(resolved, prefs, { safety: bestTopic.safety })
    };
  }

  function getOpeners(scenarioId, openersData, phraseMap, prefs) {
    const scenarios = openersData?.scenarios || [];
    const scenario = scenarios.find(s => s.id === scenarioId);
    if (!scenario) return { status: 'empty', scenario: null, options: [] };

    let rawOptions = [];
    if (scenario.randomPool) {
      for (const s of scenarios) {
        if (!s.randomPool) rawOptions.push(...s.options.map(o => ({ ...o, _label: s.label })));
      }
    } else {
      rawOptions = scenario.options.map(o => ({ ...o, _label: scenario.label }));
    }

    const resolved = rawOptions
      .map(o => resolveOption(o, phraseMap, 'opener', o._label))
      .filter(Boolean);

    let ranked = rankOptions(resolved, prefs, { safety: false });
    if (scenario.randomPool) {
      // Light shuffle for "随便来一句" while keeping stage filter intact
      ranked = [...ranked].sort(() => Math.random() - 0.5);
    }

    return {
      status: ranked.length ? 'matched' : 'unmatched',
      scenario,
      options: ranked
    };
  }

  function matchPolish(rawInput, polishData, prefs, manualIntentId) {
    const intents = polishData?.intents || [];
    const trimmed = String(rawInput || '').trim();
    const normalized = normalizeForMatch(trimmed);

    if (manualIntentId) {
      const intent = intents.find(it => it.id === manualIntentId);
      if (intent) {
        const resolved = intent.options.map(o => resolveOption(o, new Map(), 'polish', intent.label));
        return {
          status: 'matched',
          manual: true,
          intent,
          options: rankOptions(resolved, prefs, { safety: false })
        };
      }
    }

    if (!normalized) {
      return { status: 'empty', options: [] };
    }

    // Score intents by longest matched key
    let bestIntent = null;
    let bestScore = 0;

    for (const intent of intents) {
      for (const rawKey of intent.keys || []) {
        const nk = normalizeForMatch(rawKey);
        if (!nk) continue;
        if (normalized === nk) {
          const score = nk.length * 3 + 20;
          if (score > bestScore) {
            bestScore = score;
            bestIntent = intent;
          }
        } else if (normalized.includes(nk)) {
          const score = nk.length * 2;
          if (score > bestScore) {
            bestScore = score;
            bestIntent = intent;
          }
        }
      }
    }

    if (!bestIntent) {
      return {
        status: 'unmatched',
        reason: '暂时没找到贴切说法。目前润色优先覆盖常见短句，你可以直接点选下方相近意图，或去话术库搜索。',
        suggestedIntents: intents,
        options: []
      };
    }

    const resolved = bestIntent.options.map(o => resolveOption(o, new Map(), 'polish', bestIntent.label));
    return {
      status: 'matched',
      manual: false,
      intent: bestIntent,
      options: rankOptions(resolved, prefs, { safety: false })
    };
  }

  return {
    STAGES,
    PERSONALITIES,
    GOALS,
    REL_TO_LEVEL,
    normalizeBase,
    normalizeForMatch,
    resolveOption,
    rankOptions,
    matchReply,
    getOpeners,
    matchPolish
  };
});
