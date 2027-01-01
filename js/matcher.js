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

  function getSemanticIntentKey(primary) {
    const txt = String(primary || '');
    if (!txt.trim()) return '';
    if (/不用.{0,3}回|不需要回|别回我|不急着回|nggak\s+usah\s+(?:buru-buru\s+)?balas|tidak\s+perlu\s+balas/i.test(txt)) return 'no_reply_needed';
    if (/快去睡|赶紧睡|早点睡|安心睡|睡个好觉|tidur\s+(?:duluan|nyenyak|lebih\s+awal|lebih\s+cepat)|cepet\s+tidur|segera\s+tidur/i.test(txt)) return 'push_sleep';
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

    const ID_SLANG_MAP = [
      [/\bgamau\b|\bgakmau\b/g, 'nggak mau'],
      [/\b(?:gak|ga|ngga|g)\b/g, 'nggak'],
      [/\bbgt\b/g, 'banget'],
      [/\b(?:udh|ud)\b/g, 'udah'],
      [/\bblm\b/g, 'belum'],
      [/\byg\b/g, 'yang'],
      [/\bjgn\b/g, 'jangan'],
      [/\blg\b/g, 'lagi'],
      [/\bmkn\b/g, 'makan'],
      [/\btdr\b/g, 'tidur'],
      [/\bkrj\b/g, 'kerja'],
      [/\bskrg\b|\bskrng\b/g, 'sekarang'],
      [/\bdmn\b/g, 'di mana'],
      [/\bkpn\b/g, 'kapan'],
      [/\bbrp\b/g, 'berapa'],
      [/\b(?:bntar|bntr)\b/g, 'bentar'],
      [/\b(?:nyampe|smpe)\b/g, 'sampai'],
      [/\b(?:tlp|telp|tlpn)\b/g, 'telepon'],
      [/\b(?:km|kmu)\b/g, 'kamu'],
      [/\b(?:aq|ak)\b/g, 'aku'],
      [/\bsm\b/g, 'sama'],
      [/\b(?:pengin|pgn)\b/g, 'pengen'],
      [/\b(?:laper)\b/g, 'lapar'],
      [/\b(?:mks|makasi)\b/g, 'makasih'],
      [/\b(?:gpp|gpapa)\b/g, 'gapapa'],
      [/\b(?:bkn)\b/g, 'bukan'],
      [/\b(?:tp)\b/g, 'tapi'],
      [/\b(?:dpt)\b/g, 'dapat']
    ];

    function normalizeForMatch(str) {
      let stripped = String(str || '')
        .toLowerCase()
        .replace(/([a-z])\1{2,}/g, '$1')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
      for (let i = 0; i < ID_SLANG_MAP.length; i++) {
        stripped = stripped.replace(ID_SLANG_MAP[i][0], ID_SLANG_MAP[i][1]);
      }
      return normalizeBase(stripped).replace(/\s+/g, ' ').trim();
    }

    function normalizeEventState(val) {
      if (!val || val === 'any') return 'any';
      if (val === 'preparing') return 'planned';
      return val;
    }

    const V27_INVITE_TOPICS = new Set([
      'ask_you_eat', 'invite_coffee_tea', 'coffee_time', 'invite_movie_show', 'music_movie',
      'gaming_time', 'invite_walk_stroll', 'friends_hangout', 'shopping_spree',
      'transition_to_date', 'phone_call_invite', 'invite_accepted_happy',
      'after_date_agreed_next', 'invite_spontaneous', 'confirm_date_detail', 'date_running_late'
    ]);

    function detectClauseEvent(text) {
      if (/吃饭|早饭|午饭|晚饭|夜宵|饭|\bmakan\b|\bsarapan\b/i.test(text)) return 'eat';
      if (/看电影|电影|追剧|\bnonton\b/i.test(text)) return 'movie';
      if (/喝咖啡|咖啡|奶茶|美式|拿铁|卡布|星巴克|\bngopi\b|\bkopi\b|\bboba\b|\blatte\b|\bmatcha\b|\bamericano\b/i.test(text)) return 'coffee';
      if (/玩游戏|打游戏|游戏|开黑|\bmain\s+game\b|\bmain\b/i.test(text)) return 'game';
      if (/散步|走走|出门|出去玩|\bjalan\b|\bnongkrong\b|\bkeluar\b/i.test(text)) return 'walk';
      if (/逛街|商场|\bbelanja\b/i.test(text)) return 'shopping';
      if (/见面|见你|约会|\bketemu\b|\bketemuan\b/i.test(text)) return 'meet';
      if (/打电话|打语音|语音|电话|\btelepon|\btelpon|\bcall\b/i.test(text)) return 'call';
      if (/旅行|旅游|\bliburan\b|\btrip\b/i.test(text)) return 'travel';
      if (/加班|上班|工作|\bkerja\b|\blembur\b/i.test(text)) return 'work';
      if (/睡觉|睡了|困|\btidur\b|\bngantuk\b/i.test(text)) return 'sleep';
      return 'general';
    }

    function eventToPositiveTopic(ev) {
      if (ev === 'eat') return 'ask_you_eat';
      if (ev === 'coffee') return 'invite_coffee_tea';
      if (ev === 'movie') return 'invite_movie_show';
      if (ev === 'walk') return 'invite_walk_stroll';
      if (ev === 'game') return 'gaming_time';
      if (ev === 'shopping') return 'shopping_spree';
      if (ev === 'call') return 'phone_call_invite';
      if (ev === 'meet') return 'transition_to_date';
      if (ev === 'sleep') return 'sleepy';
      return null;
    }

    function buildIntentFrame(rawMessage, norm, inputFacts) {
      const f = inputFacts?.facts || new Set();
      const rawClean = String(rawMessage || '').trim()
        .replace(/\bgamau\b|\bgakmau\b/gi, 'nggak mau')
        .replace(/\bngga\b|\bgak\b|\bga\b/gi, 'nggak');
      const normColloq = String(norm || rawClean)
        .replace(/\bgamau\b|\bgakmau\b/gi, 'nggak mau')
        .replace(/\bngga\b|\bgak\b|\bga\b/gi, 'nggak');

      const clausesRaw = rawClean.split(/(?:但是|不过|只是|却|但|[，,；;。!！]|\btapi\b|\bcuma\b|\bnamun\b|\btetapi\b|\bmelainkan\b)/i)
        .map(s => s.trim()).filter(Boolean);

      const hasDoubleNeg = /不是不想|并非不想|不排斥|不拒绝|没说不答应|没说不想|我可没说|不是不饿|不讨厌|\bbukan\s+nggak\s+(?:mau|laper|lapar|suka|kangen|bisa)\b|\bsiapa\s+bilang.*nggak\b|\bbelum\s+nolak\b|\bnggak\s+benci\b/i.test(normColloq);
      const isFeelingsQ = /(?:你是不是|是不是)(?:不想|不喜欢|不想理|讨厌).{0,6}(?:见我|我)|\bkamu\s+nggak\s+mau\s+ketemu\s+aku\b/i.test(normColloq);
      const isSoloNeg = /(?:不想|不喜欢).{0,2}(?:一个人|自己).{0,4}(?:吃|喝|逛|看|玩|住)|\bnggak\s+mau\s+(?:makan|nonton|jalan|pergi)\s+sendirian\b/i.test(normColloq);

      const clauses = clausesRaw.map(ct => {
        const neg = /不想|不愿意|不太想|不想再|不打算|没心情|不去|别再?|不要再?|skip|\bnggak\s+(?:mau|pengen|pengin|bisa|jadi)\b|\btidak\s+mau\b|\b(?:belum|jangan)\s+(?:mau|ajak|ngajak|hubungi|chat)\b/i.test(ct);
        const ev = detectClauseEvent(ct);
        return { text: ct, polarity: neg ? 'negative' : 'affirmative', event: ev };
      });

      const primaryEvent = detectClauseEvent(normColloq);
      let intent = 'unknown';
      let boundary = 'none';
      let compoundPositiveTopic = null;

      // Compound contrast detection: Clause 1 negated, Clause 2 affirmative invite/want!
      if (clauses.length >= 2 && clauses[0].polarity === 'negative' && clauses[clauses.length - 1].polarity === 'affirmative') {
        const c1 = clauses[0];
        const c2 = clauses[clauses.length - 1];
        const isReplyExcuse = /回你|回复|接电话|挂电话|放你鸽子|\bbalas\b|\bangkat\b|\btelepon\b/i.test(c1.text);
        const hasReschedule2 = /改天|下次|周末|换一天|另约|补上|\bganti\s+hari\b|\bweekend\b|\blain\s+kali\b|\breschedule\b/i.test(c2.text);
        const hasBusy2 = /没空|忙|累|开会|有事|状态不好|困|静音|\bsibuk\b|\bcapek\b|\bmeeting\b|\bngantuk\b|\bsilent\b/i.test(c2.text);
        const hasFullOrTaste = /饱|刚吃|不饿|辣|油腻|清淡|懒得|还没准备|\bkenyang\b|\bmager\b/i.test(c2.text);
        if (hasReschedule2 && !/开心|愉快|超级开心|\bseru\b|\bseneng\b|\bsenang\b/i.test(c1.text) && (/没空|有事|不去|不见|先不|skip|nggak\s+bisa|belum\s+bisa|batal/i.test(c1.text) || hasDoubleNeg)) {
          intent = 'reschedule';
          boundary = 'temp_space';
        } else if (hasDoubleNeg && !isReplyExcuse && hasBusy2 && !hasFullOrTaste && (primaryEvent === 'meet' || /见你|见面|\bketemu\b/i.test(c1.text))) {
          intent = 'reschedule';
          boundary = 'temp_space';
        } else if (!hasDoubleNeg && !isReplyExcuse && c2.event !== 'general' && /想|要|一起|吧|吗|来杯|喝|吃|去|打|看|陪|直接|坐坐|聊聊|换成|改|\bmau\b|\bpengen\b|\byuk\b|\bayo\b|\baja\b/i.test(c2.text)) {
          if (c2.event !== c1.event || /喝|吃|去|坐坐|聊聊|换成|来杯|\baja\b|\bkopi\b|\bpark\b/i.test(c2.text)) {
            intent = 'invite';
            compoundPositiveTopic = eventToPositiveTopic(c2.event);
          }
        }
      }

      if (intent === 'unknown') {
        if (isFeelingsQ) {
          intent = 'ask_feelings';
        } else if (isSoloNeg) {
          intent = 'solo_negation';
        } else if (hasDoubleNeg && /没空|这周太忙|地点|\blokasi\b/i.test(normColloq) && !/回你|回复|接电话|\bbalas\b|\bangkat\b/i.test(normColloq)) {
          intent = 'reschedule';
          boundary = 'temp_space';
        } else if (/(?<!先)别再?(?:联系|找|发消息|给我发消息|发了)|不要再?(?:联系|找|发消息)|\bjangan\s+(?:hubungi|chat|kontak|cari)\b/i.test(normColloq) && !/先别找我|先别联系|dulu\b/i.test(normColloq)) {
          intent = 'stop_contact';
          boundary = 'stop_contact';
        } else if (/别再?(?:约|叫)我|不要再?(?:约|叫)我|\bjangan\s+(?:ajak|ngajak)\b/i.test(normColloq)) {
          intent = 'stop_invite';
          boundary = 'stop_invite';
        } else if (
          !hasDoubleNeg &&
          /(?:(?:今天|今晚|明天).{0,8}(?:没空|有事|不方便|去不了|太累).{0,8}(?:改天|下次|换一天|改期|另约|周末)|(?:今天|今晚|明天)(?:有事|没空).{0,4}改天|\b(?:hari\s+ini|besok|malam\s+ini|weekend\s+ini).{0,16}(?:nggak|belum)\s+bisa.{0,12}(?:ganti\s+hari|lain\s+kali|reschedule|kapan-kapan)\b|\bskip\s+dulu\b.{0,12}\b(?:weekend|lain\s+kali|besok|ganti\s+hari)\b)/i.test(normColloq)
        ) {
          intent = 'reschedule';
          boundary = 'none';
        } else if (
          !hasDoubleNeg &&
          !/(?:和你|跟你|陪你|一起|\bbareng\b|\bsama\s+kamu\b)/i.test(normColloq) &&
          !/(?:饱|刚吃|不饿|辣|油腻|清淡|\bkenyang\b)/i.test(normColloq) &&
          /(?:没胃口|不太?想吃(?:早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|饭|东西)|\bnggak\s+mau\s+(?:makan|sarapan)\b)/i.test(normColloq)
        ) {
          intent = 'no_appetite';
          boundary = 'none';
        } else if (
          !hasDoubleNeg &&
          !isFeelingsQ &&
          !isSoloNeg &&
          !/我可没说|谁说|开心|愉快|很开心|超级开心|\bseru\b|\bseneng\b|\bsenang\b/i.test(normColloq) &&
          primaryEvent !== 'work' && primaryEvent !== 'sleep' &&
          /(?:不想|不愿意|不太想|不想再|没心情|不打算|不想去|不去)(?:和|跟|陪|一起|去|出去|你|打|玩|吃|看|喝|逛|见|聊|个|顿|场|部|局|通|杯){0,5}(?:吃饭|吃早饭|吃午饭|吃晚饭|吃夜宵|饭|看电影|电影|追剧|玩游戏|打游戏|开黑|游戏|喝咖啡|喝奶茶|咖啡|散步|走走|逛街|出门|出去玩|见面|见你|约会|打电话|打语音|语音|旅行|旅游)|\bnggak\s+(?:mau|pengen|pengin|bisa|tertarik)\s+(?:makan|sarapan|nonton|ngopi|minum|main(?:\s+game)?|jalan(?:-jalan)?|nongkrong|belanja|ketemu|ketemuan|telepon(?:an)?|telpon(?:an)?|call|liburan|trip)\s+(?:bareng|sama)\b|\bnggak\s+mau\s+(?:diajak|ketemu|ketemuan)\b/i.test(normColloq) &&
          !/(?:改天|下次|补上|换一天|\bganti\s+hari\b|\blain\s+kali\b)/i.test(normColloq)
        ) {
          intent = 'reject_invite';
          boundary = 'reject_once';
        } else if (f.has('meet_pre_nervous')) {
          intent = 'pre_meet';
        } else if (f.has('ask_home_yet') || f.has('ask_busy_done')) {
          intent = 'ask_status';
        } else if (/几点.{0,3}(?:见面|碰面|碰头|方便|钟|见)|什么时候碰面|\bjam\s+berapa\s+(?:kita\s+)?ketemu|\bketemu\s+jam\s+berapa/i.test(normColloq)) {
          intent = 'ask_time';
        } else if (/(?:在哪|去哪|选哪|约在).{0,4}(?:见面|碰面|地方|店见)|\bketemu(?:an)?\s+di\s+mana|\bdi\s+mana\s+ketemu/i.test(normColloq)) {
          intent = 'ask_place';
        } else if (!f.has('cancelled_meet') && inputFacts?.eventState !== 'cancelled' && [...f].some(x => x.startsWith('invite_'))) {
          intent = 'invite';
        }
      }

      const timeState = f.has('meet_pre_nervous') ? 'planned'
        : (inputFacts?.eventState === 'cancelled' || intent === 'reject_invite' || intent === 'stop_invite' || intent === 'stop_contact') ? 'cancelled'
        : (inputFacts?.eventState || 'unknown');

      if (hasDoubleNeg && f) {
        f.delete('reject_meet');
        f.delete('reject_invite');
      }

      // V3.1 rich semantic structure fields
      const completion = /(?:\bbelum\s+(?:beres|selesai|kelar|pulang|makan|sarapan|naik)\b|还没(?:有)?(?:做完|忙完|完成|结束|吃|下班|到家))/i.test(normColloq)
        ? 'not_done'
        : (/(?:\b(?:udah|sudah|baru|habis)\s+(?:beres|selesai|kelar|makan|sarapan)\b|已经(?:做完|忙完|完成|吃))/i.test(normColloq) ? 'done' : 'unknown');
      const isFamilyThird = /\b(?:ayah|ibu|mama|papa|ortu|orang\s+tua|bapak)\b|爸爸|妈妈|父母|家里人/i.test(normColloq);
      const isFoodTemp = /\b(?:bakso|mie|soto|sop|sup|bubur|kopi|teh|susu|minum|makan|makanan|minuman)\b.{0,12}\b(?:panas|dingin|hangat)\b/i.test(normColloq);
      const isMissHomeOrFood = /\b(?:kangen|rindu)\b.{0,18}\b(?:rumah|kampung|masakan|makanan|ibu|mama|ayah|papa|orang\s+tua|keluarga)\b/i.test(normColloq);
      const isNoRaise = /\b(?:belum|nggak|tidak)\s+(?:ada\s+)?(?:naik\s+gaji|kenaikan\s+gaji)\b|没涨工资|还没加薪/i.test(normColloq);
      const isDeclineCallChat = /\b(?:nggak|tidak)\s+mau\s+(?:telpon|telepon|call|vc)\b.{0,12}\bchat\b|\bchat\s+aja\b.{0,12}\b(?:jangan|nggak)\s+(?:telpon|telepon|call)\b|不想打电话.{0,6}打字/i.test(normColloq);
      const isKeepDistance = /\bjaga\s+jarak\b|保持距离/i.test(normColloq);
      const isForgetTiredCompliment = /\bkamu\b.{0,24}\b(?:lupa|hilang|ilang)\b.{0,16}\b(?:capek|cape|lelah|sedih|bete|stres)\b/i.test(normColloq);
      const checkupResult = /\bhasil\b.{0,18}\b(?:bagus|baik|normal|aman|membaik)\b|结果(?:很好|正常|不错)/i.test(normColloq)
        ? 'positive'
        : (/\bhasil\b.{0,18}\b(?:belum\s+keluar|pending|nunggu|menunggu)\b|结果还没出来/i.test(normColloq) ? 'pending' : 'unknown');

      return {
        event: primaryEvent,
        subject: inputFacts?.subject || (isFamilyThird ? 'third_person' : 'partner'),
        target: isSoloNeg ? 'solo' : (primaryEvent !== 'general' && /你|跟你|和你|\bkamu\b/i.test(normColloq) ? 'user' : 'unknown'),
        intent: isDeclineCallChat ? 'decline_call' : (isKeepDistance ? 'need_space' : (isForgetTiredCompliment ? 'compliment' : intent)),
        emotion: /\b(?:capek|cape|lelah|tepar)\b/i.test(normColloq) && !isForgetTiredCompliment ? 'tired'
          : (/\b(?:sedih|galau|nangis|kecewa)\b/i.test(normColloq) && !isForgetTiredCompliment ? 'sad'
          : (/\b(?:senang|happy|seru|bahagia|syukurlah)\b/i.test(normColloq) || isForgetTiredCompliment ? 'happy'
          : (/\b(?:marah|kesel|emosi|sebel)\b/i.test(normColloq) ? 'angry' : 'neutral'))),
        polarity: (intent === 'reject_invite' || intent === 'stop_invite' || intent === 'stop_contact' || intent === 'no_appetite' || isNoRaise || isKeepDistance) ? 'negative' : (compoundPositiveTopic ? 'mixed' : (inputFacts?.polarity || 'affirmative')),
        timeState,
        completion,
        checkupResult,
        isFamilyThird,
        isFoodTemp,
        isMissHomeOrFood,
        isNoRaise,
        isDeclineCallChat,
        isKeepDistance,
        isForgetTiredCompliment,
        question: /[?？]/.test(String(rawMessage || '')),
        boundary: isKeepDistance ? 'temp_space' : boundary,
        confidence: intent === 'unknown' ? 0.5 : 0.92,
        compoundPositiveTopic,
        hasDoubleNeg,
        clauses
      };
    }

    function isTopicCompatibleWithFrame(topicId, frame) {
      if (!frame || !topicId) return true;
      if (frame.isKeepDistance) {
        return topicId === 'boundary' || topicId === 'space' || topicId === 'need_space_not_reject';
      }
      if (frame.isDeclineCallChat) {
        return topicId === 'decline_call_now' || topicId === 'boundary';
      }
      if (frame.isForgetTiredCompliment) {
        return !['tired', 'sad', 'annoyed', 'work_rant', 'sick'].includes(topicId);
      }
      if (frame.completion === 'not_done' && ['task_done', 'offwork', 'ate', 'full_eating'].includes(topicId)) {
        return false;
      }
      if (frame.completion === 'done' && ['currently_eating', 'not_had_time_to_eat'].includes(topicId)) {
        return false;
      }
      if (frame.isNoRaise && ['salary_raise', 'promotion', 'good_news_general'].includes(topicId)) {
        return false;
      }
      if (frame.polarity === 'negative' && topicId === 'promotion') {
        return false;
      }
      if (frame.checkupResult === 'positive' && ['family_checkup_pending', 'family_checkup_retest'].includes(topicId)) {
        return false;
      }
      if (frame.checkupResult === 'pending' && ['family_checkup_good'].includes(topicId)) {
        return false;
      }
      if (frame.isFoodTemp && ['hot_weather', 'cold_weather'].includes(topicId)) {
        return false;
      }
      if (frame.isMissHomeOrFood && topicId === 'missyou') {
        return false;
      }
      if (frame.isFamilyThird && topicId === 'sick') {
        return false;
      }
      if (frame.compoundPositiveTopic) {
        if (topicId === 'reject_date' || topicId === 'stop_contact') return false;
        return true;
      }
      if (frame.hasDoubleNeg && frame.intent !== 'stop_contact' && frame.intent !== 'stop_invite' && frame.intent !== 'reject_invite') {
        if (topicId === 'reject_date' || topicId === 'stop_contact') return false;
      }
      if (frame.intent === 'stop_contact') {
        return topicId === 'stop_contact' || topicId === 'space';
      }
      if (frame.intent === 'stop_invite') {
        return topicId === 'reject_date' || topicId === 'stop_contact';
      }
      if (frame.intent === 'reject_invite') {
        if (V27_INVITE_TOPICS.has(topicId)) return false;
        if (['ate', 'full_eating', 'currently_eating', 'hungry', 'morning'].includes(topicId)) return false;
        return true;
      }
      if (frame.intent === 'no_appetite') {
        return topicId !== 'reject_date' && topicId !== 'stop_contact';
      }
      if (frame.intent === 'reschedule') {
        return topicId !== 'stop_contact';
      }
      if (frame.intent === 'ask_feelings') {
        return topicId !== 'reject_date' && topicId !== 'stop_contact';
      }
      if (frame.intent === 'ask_time' || frame.intent === 'ask_place') {
        return !['confirm_date_detail', 'after_first_date', 'reject_date', 'stop_contact'].includes(topicId);
      }
      if (frame.intent === 'pre_meet' || frame.timeState === 'planned' || frame.timeState === 'future') {
        if (topicId === 'after_first_date') return false;
      }
      if (frame.intent === 'invite') {
        return !['reject_date', 'stop_contact', 'ate', 'full_eating', 'after_first_date'].includes(topicId);
      }
      return true;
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

    // =========================================================================
    // V3.1 Multi-Layer Offline Retrieval Indices (Lexicon + BM25 + Char 3-gram)
    // =========================================================================
    const lexicon = bundle?.lexicon || null;
    const fillerSet = new Set((lexicon?.fillerTokens || [
      'nih','sih','deh','dong','ya','yah','kok','tuh','lah','mah','kan','aja','doang',
      'banget','gitu','kayak','agak','lumayan','beneran','emang','cuma','tadi','dulu',
      'masih','ini','itu','yang','dan','atau','di','ke','dari','sama','dengan','buat',
      'untuk','pas','kalau','soal','jadi','juga','terus','aku','kamu','dia','kita'
    ]).map(t => normalizeForMatch(t)).filter(Boolean));

    const lexPhraseEntries = [];
    const topicDocs = topics.map(() => new Set()); // normalized content tokens per topic
    const topicNgrams = topics.map(() => new Set()); // char 3-grams per topic

    function addCharNgrams(set, str) {
      const s = String(str || '').replace(/\s+/g, '');
      if (s.length < 3) return;
      for (let i = 0; i <= s.length - 3; i++) {
        set.add(s.slice(i, i + 3));
      }
    }

    function contentTokens(normStr) {
      return String(normStr || '').split(/\s+/).filter(t => t && t.length >= 2 && !fillerSet.has(t));
    }

    // Index all topic keys (non-CJK especially)
    topics.forEach((topic, idx) => {
      for (const rk of (topic.keys || [])) {
        const nk = normalizeForMatch(rk);
        if (!nk || hasNonSpaceScript(nk)) continue;
        for (const tok of contentTokens(nk)) {
          topicDocs[idx].add(tok);
          if (tok.length >= 4) addCharNgrams(topicNgrams[idx], tok);
        }
      }
    });

    // Index shared Indonesian semantic lexicon (when provided)
    if (lexicon && Array.isArray(lexicon.concepts)) {
      for (const c of lexicon.concepts) {
        const validIdxs = (c.topics || []).map(id => topicById.get(id)).filter(x => x !== undefined);
        if (!validIdxs.length) continue;
        const w = Number(c.weight || 1.0);
        for (const rawTerm of (c.terms || [])) {
          const nt = normalizeForMatch(rawTerm);
          if (!nt) continue;
          lexPhraseEntries.push({ nt, idxs: validIdxs, weight: w, len: nt.split(/\s+/).length });
          for (const idx of validIdxs) {
            for (const tok of contentTokens(nt)) {
              topicDocs[idx].add(tok);
              if (tok.length >= 4) addCharNgrams(topicNgrams[idx], tok);
            }
          }
        }
      }
    }
    // Sort longer phrases first for higher-specificity lexicon matching
    lexPhraseEntries.sort((a, b) => b.nt.length - a.nt.length);

    // Build BM25-like IDF map over topicIdx
    const tokInvIdx = new Map(); // token -> Array<topicIdx>
    const totalDocs = Math.max(1, topics.length);
    for (let idx = 0; idx < topics.length; idx++) {
      for (const tok of topicDocs[idx]) {
        if (!tokInvIdx.has(tok)) tokInvIdx.set(tok, []);
        tokInvIdx.get(tok).push(idx);
      }
    }
    const tokIdf = new Map();
    for (const [tok, list] of tokInvIdx.entries()) {
      const df = list.length;
      tokIdf.set(tok, Math.log((totalDocs - df + 0.5) / (df + 0.5) + 1));
    }

    // Build char 3-gram inverted index
    const ngramInvIdx = new Map(); // 3-gram -> Array<topicIdx>
    for (let idx = 0; idx < topics.length; idx++) {
      for (const ng of topicNgrams[idx]) {
        if (!ngramInvIdx.has(ng)) ngramInvIdx.set(ng, []);
        ngramInvIdx.get(ng).push(idx);
      }
    }

    const SHORT_AFFIRM_RE = /^(?:iya|iy|ya|yes|yup|yap|yoi|hooh|bener|benar|betul|banget|pastinya|jelas|siap|oke|ok|sip|boleh|gas|gaskeun|mau|tentu)$/i;
    const SHORT_NEG_RE = /^(?:nggak|ngga|gak|ga|gk|tidak|engga|enggak|belum|blm|belom|bukan|jangan|skip)$/i;
    const SHORT_DONE_RE = /^(?:udah|sudah|dah|udh|beres|kelar|selesai)$/i;
    const SHORT_NOTYET_RE = /^(?:belum|blm|belom)$/i;
    const SHORT_UNSURE_RE = /^(?:gatau|gatw|nggak tau|tidak tau|terserah|bebas|hmm|hm|bingung|mungkin|lihat nanti)$/i;
    const SHORT_LAUGH_RE = /^(?:wkwk+|haha+|hehe+|hihi+|lol)$/i;

    function resolveShortReplyWithContext(prevRaw, currNorm) {
      const prevN = normalizeForMatch(prevRaw);
      if (!prevN || !currNorm) return null;
      const tokens = currNorm.split(/\s+/).filter(Boolean);
      if (tokens.length > 3) return null;

      const isAff = SHORT_AFFIRM_RE.test(currNorm);
      const isNeg = SHORT_NEG_RE.test(currNorm);
      const isDone = SHORT_DONE_RE.test(currNorm);
      const isNotYet = SHORT_NOTYET_RE.test(currNorm);
      const isUnsure = SHORT_UNSURE_RE.test(currNorm);
      const isLaugh = SHORT_LAUGH_RE.test(currNorm);
      if (!isAff && !isNeg && !isDone && !isNotYet && !isUnsure && !isLaugh) return null;

      if (isLaugh) return { topicId: 'laugh', reason: 'ctx_laugh' };
      if (/capek|cape|lelah|tepar|tired|exhaust/.test(prevN)) {
        if (isAff) return { topicId: 'tired', reason: 'ctx_tired_yes' };
        if (isNeg) return { topicId: 'fine', reason: 'ctx_tired_no' };
      }
      if (/kangen|rindu|miss/.test(prevN)) {
        if (isAff) return { topicId: 'missyou', reason: 'ctx_miss_yes' };
        if (isNeg) return { topicId: 'boundary', reason: 'ctx_miss_no' };
      }
      if (/makan|sarapan|eat|laper|lapar/.test(prevN)) {
        if (isDone || isAff) return { topicId: 'ate', reason: 'ctx_eat_done' };
        if (isNotYet) return { topicId: 'hungry', reason: 'ctx_eat_not_yet' };
        if (isNeg) return { topicId: 'no_appetite', reason: 'ctx_eat_no' };
      }
      if (/ketemu|jalan|ngopi|nonton|mabar|nongkrong|meet/.test(prevN)) {
        if (isAff) return { topicId: 'invite_accepted_happy', reason: 'ctx_invite_yes' };
        if (isNeg) return { topicId: 'reject_date', reason: 'ctx_invite_no' };
        if (isUnsure) return { topicId: 'invite_hesitate_negotiate', reason: 'ctx_invite_unsure' };
      }
      if (/telpon|telepon|call|vc/.test(prevN)) {
        if (isAff) return { topicId: 'phone_call_invite', reason: 'ctx_call_yes' };
        if (isNeg) return { topicId: 'decline_call_now', reason: 'ctx_call_no' };
      }
      if (/sibuk|busy|kerja|meeting|rapat|lembur/.test(prevN)) {
        if (isAff) return { topicId: 'busy', reason: 'ctx_busy_yes' };
        if (isDone) return { topicId: 'offwork', reason: 'ctx_busy_done' };
        if (isNotYet) return { topicId: 'overtime', reason: 'ctx_busy_not_done' };
        if (isNeg) return { topicId: 'ask_free_time', reason: 'ctx_busy_free' };
      }
      if (/marah|kesel|kesal|ngambek|angry|bad mood/.test(prevN)) {
        if (isAff) return { topicId: 'angry', reason: 'ctx_angry_yes' };
        if (isNeg) return { topicId: 'fine', reason: 'ctx_angry_no' };
      }
      if (/sedih|galau|sad|nangis|down/.test(prevN)) {
        if (isAff) return { topicId: 'sad', reason: 'ctx_sad_yes' };
        if (isNeg) return { topicId: 'fine', reason: 'ctx_sad_no' };
      }
      if (/sakit|demam|flu|pusing|sick/.test(prevN)) {
        if (isDone && /nggak|tidak/.test(prevN)) return { topicId: 'fine', reason: 'ctx_sick_recovered' };
        if (isAff) return { topicId: 'sick', reason: 'ctx_sick_yes' };
        if (isNeg) return { topicId: 'fine', reason: 'ctx_sick_no' };
      }
      if (/ngantuk|tidur|sleep|bobo|melek/.test(prevN)) {
        if (isAff) return { topicId: 'sleepy', reason: 'ctx_sleep_yes' };
        if (isNeg || isNotYet) return { topicId: 'insomnia', reason: 'ctx_sleep_no' };
      }
      if (/sampai|nyampe|rumah|home/.test(prevN)) {
        if (isAff || isDone) return { topicId: 'home', reason: 'ctx_home_yes' };
        if (isNeg || isNotYet) return { topicId: 'otw', reason: 'ctx_home_not_yet' };
      }
      if (/gaji|payday|naik gaji/.test(prevN)) {
        if (isAff || isDone) return { topicId: 'payday', reason: 'ctx_payday_yes' };
        if (isNotYet || isNeg) return { topicId: 'salary_wait_end_month', reason: 'ctx_payday_not_yet' };
      }
      if (/ujian|exam|lulus/.test(prevN)) {
        if (isAff || isDone) return { topicId: 'exam_pass', reason: 'ctx_exam_pass' };
        if (isNeg || isNotYet) return { topicId: 'exam_fail', reason: 'ctx_exam_fail' };
      }
      if (/aman|baik|oke|sehat|fine/.test(prevN)) {
        if (isAff) return { topicId: 'fine', reason: 'ctx_fine_yes' };
        if (isNeg) return { topicId: 'sad', reason: 'ctx_fine_no' };
      }
      if (/senang|seru|happy|bagus/.test(prevN)) {
        if (isAff) return { topicId: 'good_news_general', reason: 'ctx_good_yes' };
        if (isNeg) return { topicId: 'sad', reason: 'ctx_good_no' };
      }
      if (/bosen|gabut|bosan|bored/.test(prevN)) {
        if (isAff) return { topicId: 'bored', reason: 'ctx_bored_yes' };
        if (isNeg) return { topicId: 'fine', reason: 'ctx_bored_no' };
      }
      if (/hujan|rain/.test(prevN)) {
        if (isAff) return { topicId: 'rain', reason: 'ctx_rain_yes' };
        if (isNeg) return { topicId: 'hot_weather', reason: 'ctx_rain_no' };
      }
      if (/suka|sayang|love|serius/.test(prevN)) {
        if (isAff) return { topicId: 'subtle_confess_hint', reason: 'ctx_like_yes' };
        if (isNeg) return { topicId: 'boundary', reason: 'ctx_like_no' };
      }
      if (isUnsure) return { topicId: 'indecisive', reason: 'ctx_unsure' };
      return null;
    }

    function runMultiLayerFallback(normStr, ablationMode, intentFrame) {
      const mode = ablationMode || 'E';
      if (mode === 'A') return []; // V3.0 baseline: exact only
      const scoreMap = new Map(); // topicIdx -> { lex, bm25, ngram, total }
      const bump = (idx, field, val) => {
        if (!scoreMap.has(idx)) scoreMap.set(idx, { lex: 0, bm25: 0, ngram: 0, total: 0 });
        scoreMap.get(idx)[field] += val;
      };

      // Layer B: Shared Lexicon subphrase match
      const padded = ` ${normStr} `;
      for (const e of lexPhraseEntries) {
        if (padded.includes(` ${e.nt} `)) {
          const boost = e.weight * (1 + Math.min(2, e.len - 1) * 0.45);
          for (const idx of e.idxs) bump(idx, 'lex', boost);
        }
      }

      // Layer C: Weighted BM25 token recall
      const qTokens = contentTokens(normStr);
      if ((mode === 'C' || mode === 'D' || mode === 'E') && qTokens.length > 0) {
        for (const qt of qTokens) {
          const postings = tokInvIdx.get(qt);
          if (!postings) continue;
          const idf = tokIdf.get(qt) || 0.5;
          for (const idx of postings) {
            const dl = Math.max(1, topicDocs[idx].size);
            const normLen = 1 / (1 + 0.08 * dl);
            bump(idx, 'bm25', idf * (1.2 + normLen));
          }
        }
      }

      // Layer D: Character 3-gram similarity recall (handles affixes & typos)
      if ((mode === 'D' || mode === 'E') && qTokens.length > 0) {
        const qNgrams = new Set();
        for (const qt of qTokens) {
          if (qt.length >= 4) addCharNgrams(qNgrams, qt);
        }
        if (qNgrams.size >= 2) {
          const ngHits = new Map();
          for (const ng of qNgrams) {
            const postings = ngramInvIdx.get(ng);
            if (!postings) continue;
            for (const idx of postings) {
              ngHits.set(idx, (ngHits.get(idx) || 0) + 1);
            }
          }
          for (const [idx, overlap] of ngHits.entries()) {
            const sim = overlap / Math.max(qNgrams.size, 3);
            if (sim >= 0.25) bump(idx, 'ngram', sim * 2.2);
          }
        }
      }

      const candidates = [];
      for (const [idx, sc] of scoreMap.entries()) {
        const tid = topics[idx]?.id;
        // Layer E: Strict semantic compatibility hard filter
        if (mode === 'E' && !isTopicCompatibleWithFrame(tid, intentFrame)) continue;
        const total = sc.lex * 3.0 + sc.bm25 * 1.4 + sc.ngram * 1.1;
        if (total >= 1.15) {
          candidates.push({ idx, total, ...sc });
        }
      }
      candidates.sort((a, b) => b.total - a.total);
      return candidates;
    }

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

      // Strict whole-word boundary lexical overlap & concrete Indonesian detail echo (fixes bos vs bosan!)
      if (rawNorm && opt.primary) {
        const primaryTokens = new Set(normalizeBase(opt.primary).split(/\s+/).filter(Boolean));
        const words = inputFacts.words || [];
        const detailRe = /^(bakso|macet|revisi|lembur|hujan|bos|kopi|soto|mie|motor|ojol|kucing|gaji|shift|pusing|demam|tidur|rapat|deadline|ujian|kangen|cemburu|marah|nangis|lagu|foto|rambut|baju|film|game|telpon|telepon|laptop|kantor|rumah|kos|jalan|panas|dingin|dokter|lab|checkup|cekup|ayah|bapak|ibu|mama|sahur|puasa|nasi|sate|teh|mabar|pindahan|resign)$/;
        let overlap = 0;
        let detailEcho = 0;
        for (const w of words) {
          if (w.length >= 2 && primaryTokens.has(w)) {
            overlap++;
            if (detailRe.test(w)) detailEcho++;
          }
        }
        fit += Math.min(10, overlap * 3) + Math.min(10, detailEcho * 5);

        // Prefer natural, punchy Indonesian WhatsApp replies (5-14 words) over bloated >20-word essays
        if ((opt.contentType || 'reply') === 'reply') {
          const pwc = String(opt.primary).trim().split(/\s+/).filter(Boolean).length;
          if (pwc >= 5 && pwc <= 14) fit += 4;
          else if (pwc > 20) fit -= 6;
        }
      }

      // Quality tier preference (S/A prioritized, B fallback, C heavily demoted)
      const qTier = opt.qualityTier || (opt.ref && phraseMap.get(opt.ref)?.qualityTier) || '';
      if (qTier === 'S') fit += 10;
      else if (qTier === 'A') fit += 5;
      else if (qTier === 'B') fit -= 4;
      else if (qTier === 'C') fit -= 35;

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
        const directAnswerBoost = /^(chat-2620|chat-2621|chat-2631|chat-2632|rep-ahome-01|rep-ahome-02)$/.test(String(opt.id || '')) ? 25 : 0;
        const inFacts = ctx?.inputFacts?.facts;
        const hasSpecificReqMatch = Boolean(
          inFacts && opt.requires && opt.requires.some(r => inFacts.has(r) && /^(?:compound_|invite_|ask_home_|ask_busy_|partner_|asked_|dont_want_|solo_negation|reject_meet|cancelled_meet|stop_invite)/.test(String(r)))
        );
        return {
          ...opt,
          _hasSpecificReqMatch: hasSpecificReqMatch,
          _score: sc.total + boundaryBoost + directAnswerBoost,
          _scenarioFit: sc.scenarioScore,
          _inSweetSpot: (opt.surprise ?? 45) >= target.lo && (opt.surprise ?? 45) <= target.hi
        };
      });

      enriched.sort((a, b) => (Number(b._hasSpecificReqMatch) - Number(a._hasSpecificReqMatch)) || (b._score - a._score) || String(a.id).localeCompare(String(b.id)));
      const rankMs = performance.now() - tRank0;

      return { ranked: enriched, isSensitive, isBoundary, target, factRejected, filterMs, rankMs };
    }

    function selectDiverseBatch(ranked, seenSet, prefs, ctx, batchSize = 3) {
      const rot = ctx?.rotation || null;
      const shownSet = new Set(Array.isArray(rot?.shownIds) ? rot.shownIds.slice(-50) : []);
      const copiedSet = new Set(Array.isArray(rot?.copiedIds) ? rot.copiedIds.slice(-30) : []);
      const dislikedSet = new Set(Array.isArray(rot?.dislikedIds) ? rot.dislikedIds : []);
      const scoreGap = Number(rot?.scoreGap ?? 5);
      const rng = (rot && rot.seed !== undefined && rot.seed !== null)
        ? createSeededRandom(rot.seed)
        : (rot?.enableRandom ? Math.random : null);

      const rawUnseen = ranked.filter(o => !seenSet.has(o.id));
      const nonDislikedUnseen = rawUnseen.filter(o => !dislikedSet.has(o.id));
      // Never refill disliked items during "refresh" (seenSet.size > 0); only fall back on empty batch 1.
      const unseen = nonDislikedUnseen.length ? nonDislikedUnseen : (seenSet.size === 0 ? rawUnseen : []);
      if (!unseen.length) return { batch: [], remaining: 0 };

      const isSensitive = Boolean(ctx?.isSensitive);
      const isBoundary = Boolean(ctx?.isBoundary);
      const sceneType = ctx?.sceneType || 'daily';
      const goal = prefs?.goal || 'auto';
      const target = ctx?.target || computeTargetSweetSpot(prefs, sceneType);
      const maxQuestions = (isSensitive || sceneType === 'tired') ? 1 : 2;

      let slotOrder;
      if (isBoundary) {
        slotOrder = ['respect', 'space', 'gentle_close'];
      } else if (isSensitive) {
        slotOrder = ['understanding', 'accompany', 'support'];
      } else {
        slotOrder = scoring.goalAdjust?.[goal]?.directionOrder || ['natural', 'fun', 'heartfelt'];
      }

      const normTxt = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const isQ = o => o.primary ? isQuestionText(o.primary) : isQuestionText(o.secondary);

      const chosen = [];
      const chosenIds = new Set();
      const chosenNormTexts = new Set();
      const usedOpenings = new Set();
      const usedTechniques = new Set();
      const usedRewards = new Set();
      const usedIntentKeys = new Set();
      const chosenTokenSets = [];
      let questionCount = 0;

      function pickForDirection(dirName) {
        const dirSpec = scoring.directionSpecs?.[dirName] || {};
        const eligibleRaw = unseen.filter(cand => {
          if (chosenIds.has(cand.id)) return false;
          const nt = normTxt(cand.primary);
          if (nt && chosenNormTexts.has(nt)) return false;
          return true;
        });
        if (!eligibleRaw.length) return null;

        // Featured-card priority: surface eligible unseen curated cards first (respecting direction when present).
        const featuredEligible = eligibleRaw.filter(cand => cand._fromFeaturedCard && !dislikedSet.has(cand.id));
        if (featuredEligible.length) {
          const exactFeat = featuredEligible.filter(c => c.direction === dirName);
          const chosenFeatPool = exactFeat.length ? exactFeat : featuredEligible;
          chosenFeatPool.sort((a, b) =>
            ((a._featuredOrder ?? 99) - (b._featuredOrder ?? 99)) ||
            ((b._score ?? 0) - (a._score ?? 0)) ||
            String(a.id).localeCompare(String(b.id))
          );
          return chosenFeatPool[0];
        }

        const specificPool = eligibleRaw.filter(cand => cand._hasSpecificReqMatch);
        const eligibleAll = specificPool.length ? specificPool : eligibleRaw;
        const hasNonQAll = eligibleAll.some(u => !isQ(u));
        const qFiltered = eligibleAll.filter(cand => !(isQ(cand) && questionCount >= maxQuestions && hasNonQAll));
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

          // Semantic intent & synonym-level deduplication (primary-only for bilingual/monolingual parity)
          const intentKey = getSemanticIntentKey(cand.primary);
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
        const pickedNt = normTxt(picked.primary);
        if (pickedNt) chosenNormTexts.add(pickedNt);
        if (isQ(picked)) questionCount++;
        const ok = getOpeningKey(picked.primary);
        if (ok) usedOpenings.add(ok);
        const ik = getSemanticIntentKey(picked.primary);
        if (ik) usedIntentKeys.add(ik);
        chosenTokenSets.push(tokenSet(picked.primary || picked.secondary));
        for (const t of (picked.technique || [])) usedTechniques.add(t);
        for (const r of (picked.reward || [])) usedRewards.add(r);
      }

      for (const c of chosen) seenSet.add(c.id);
      const remaining = ranked.filter(o => !seenSet.has(o.id) && !dislikedSet.has(o.id)).length;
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

      // V3.1 Optional previous-message context for short replies (e.g. "Iya", "Belum", "Boleh")
      const ablationMode = opts?.ablationMode || 'E';
      let ctxMatch = null;
      if (ablationMode === 'E' && opts?.prevMessage) {
        ctxMatch = resolveShortReplyWithContext(opts.prevMessage, normalized);
        if (ctxMatch && topicById.has(ctxMatch.topicId)) {
          const ctxTopic = topics[topicById.get(ctxMatch.topicId)];
          const ctxResolved = (ctxTopic.options || []).map(o => resolveOption(o, 'reply', ctxTopic.name)).filter(Boolean);
          const ctxOut = filterAndRank(ctxResolved, prefs, {
            sceneType: ctxTopic.sceneType || 'daily',
            safety: Boolean(ctxTopic.safety),
            targetRewards: ctxTopic.targetRewards || [],
            inputFacts,
            rawNorm: normalized,
            disableSurprise: Boolean(opts?.disableSurprise)
          });
          if (ctxOut.ranked.length > 0) {
            return {
              status: 'matched',
              manual: false,
              matchLayer: 'context',
              contextReason: ctxMatch.reason,
              confidence: 'high',
              topic: ctxTopic,
              secondaryTopics: [],
              facts: inputFacts,
              targetSweetSpot: ctxOut.target,
              safety: ctxOut.isSensitive,
              isBoundary: ctxOut.isBoundary,
              factRejected: ctxOut.factRejected,
              timing: { matchMs: performance.now() - tMatch0, filterMs: ctxOut.filterMs, rankMs: ctxOut.rankMs },
              options: ctxOut.ranked
            };
          }
        }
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
        if (inputFacts.facts.has('day_off') && (!inputFacts.facts.has('day_shift') || /不上(?:白班|早班)/.test(rawMessage))) {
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
        if (inputFacts.facts.has('dont_want_eat') && !inputFacts.facts.has('compound_contrast_invite')) {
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

      // 3c. V2.7 Clause-Aware Intent Frame & Mandatory Topic Compatibility Filter
      const intentFrame = buildIntentFrame(trimmed, normalized, inputFacts);

      // Re-route stop_invite to reject_date with boundary='stop_invite' (don't auto-escalate to full cut-off!)
      if (intentFrame.intent === 'stop_invite') {
        const rdIdx = topicById.get('reject_date');
        if (rdIdx !== undefined) recordHit(rdIdx, 140, 119, 4, true);
        const scIdx = topicById.get('stop_contact');
        if (scIdx !== undefined) hits.delete(scIdx);
      } else if (intentFrame.intent === 'reject_invite') {
        const rdIdx = topicById.get('reject_date');
        if (rdIdx !== undefined) recordHit(rdIdx, 138, 118, 4, true);
      } else if (intentFrame.intent === 'reschedule') {
        const drIdx = topicById.get('date_reschedule');
        if (drIdx !== undefined) recordHit(drIdx, 136, 117, 4, false);
      } else if (intentFrame.intent === 'stop_contact') {
        const scIdx = topicById.get('stop_contact');
        if (scIdx !== undefined) recordHit(scIdx, 150, 120, 4, true);
      } else if (intentFrame.intent === 'no_appetite') {
        if (inputFacts && inputFacts.facts) inputFacts.facts.add('dont_want_eat');
        const fIdx = topicById.get('fine');
        if (fIdx !== undefined) recordHit(fIdx, 120, 108, 3, false);
      } else if (intentFrame.intent === 'ask_feelings') {
        const tfIdx = topicById.get('testing_feelings');
        if (tfIdx !== undefined) recordHit(tfIdx, 125, 115, 3, false);
      } else if (intentFrame.intent === 'solo_negation') {
        if (inputFacts && inputFacts.facts) inputFacts.facts.add('solo_negation');
        const aIdx = topicById.get('ask_you_eat');
        if (aIdx !== undefined && intentFrame.event === 'eat') recordHit(aIdx, 115, 106, 3, false);
      }

      // Compound clause override: keep positive invite/want in clause 2 alive!
      if (intentFrame.compoundPositiveTopic && topicById.has(intentFrame.compoundPositiveTopic)) {
        const cpId = intentFrame.compoundPositiveTopic;
        if (inputFacts && inputFacts.facts) {
          if (cpId === 'ask_you_eat') inputFacts.facts.add('invite_eat');
          else if (cpId === 'invite_coffee_tea') inputFacts.facts.add('invite_coffee');
          else if (cpId === 'invite_movie_show') inputFacts.facts.add('invite_movie');
          else if (cpId === 'invite_walk_stroll') inputFacts.facts.add('invite_hangout');
          else if (cpId === 'gaming_time') inputFacts.facts.add('invite_game');
          else if (cpId === 'phone_call_invite') inputFacts.facts.add('invite_call');
          else if (cpId === 'transition_to_date') inputFacts.facts.add('invite_hangout');
        }
        const cpIdx = topicById.get(cpId);
        recordHit(cpIdx, 145, 121, 4, false);
      }

      // Hard compatibility filter: remove ANY topic incompatible with intentFrame
      for (const idx of [...hits.keys()]) {
        const tid = topics[idx]?.id;
        if (!isTopicCompatibleWithFrame(tid, intentFrame)) {
          hits.delete(idx);
        }
      }

      // 4. Compound rules
      const hitTopicIds = new Set([...hits.keys()].map(idx => topics[idx].id));
      for (const cr of (rules.compoundRules || [])) {
        if (cr.requireTopics.every(reqId => hitTopicIds.has(reqId))) {
          const targetIdx = topicById.get(cr.targetTopicId);
          if (targetIdx !== undefined && isTopicCompatibleWithFrame(topics[targetIdx]?.id, intentFrame)) {
            recordHit(targetIdx, 120, Math.max(92, topics[targetIdx].priority || 92), 4, false);
          }
        }
      }

      // An offline ML suggestion is still subject to regular intent and final response filters.
      if (opts && opts.offlineTopic && topicById.has(opts.offlineTopic)) {
        const offIdx = topicById.get(opts.offlineTopic);
        if (isTopicCompatibleWithFrame(topics[offIdx]?.id, intentFrame)) {
          hits.clear();
          recordHit(offIdx, 95, 90, 3, false);
        }
      }

      let matchLayer = 'exact';
      if (!hits.size && !sawNegatedPositive && ablationMode !== 'A') {
        const fuzzy = runMultiLayerFallback(normalized, ablationMode, intentFrame);
        if (fuzzy.length > 0) {
          const top = fuzzy[0];
          const second = fuzzy[1] || null;
          // Use exact hit scoring if confident; keep top 3 as secondary/suggestedTopics
          const scoreRatio = second ? (top.total / Math.max(0.01, second.total)) : 2.0;
          const keepCount = Math.min(3, fuzzy.length);
          for (let i = 0; i < keepCount; i++) {
            const fc = fuzzy[i];
            const pri = i === 0 ? 72 : Math.max(50, 70 - i * 4);
            recordHit(fc.idx, fc.total * 10, pri, i === 0 ? 3 : 2, false);
          }
          matchLayer = top.lex > 0 ? 'lexicon' : (top.bm25 > 0 ? 'bm25' : 'ngram');
          // Mark borderline close-score fuzzy hits honestly in confidence
          if (scoreRatio < 1.18 && top.total < 3.5 && ablationMode === 'E') {
            matchLayer = `${matchLayer}_close`;
          }
        }
      }

      if (!hits.size) {
        return {
          status: 'unmatched',
          negated: sawNegatedPositive,
          matchLayer: 'none',
          facts: inputFacts,
          intentFrame,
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

      // Final Consistency Validation (V2.7): applies to primary, secondary, and fallback paths
      const finalOptions = ranked.filter(o => {
        const id = String(o.id || '');
        const txt = String(o.primary || o.secondary || '');
        if (intentFrame.intent === 'reject_invite' || intentFrame.intent === 'stop_invite' || intentFrame.intent === 'stop_contact') {
          if (/^(rep-inv|chat-2206|chat-2207|chat-2190|chat-2192)/.test(id)) return false;
          if (/好呀，?一起|约饭必须响应|Boleh yuk makan|Gas aja|Siap aku mau|oke gas aku ikut/i.test(txt)) return false;
        }
        if (intentFrame.intent === 'stop_contact' || intentFrame.intent === 'stop_invite') {
          if (/什么时候有空|改天再约|别害羞|再考虑一下|kapan kamu free|jangan malu/i.test(txt)) return false;
        }
        if (intentFrame.timeState === 'planned' || intentFrame.timeState === 'future') {
          if (/今天算是验证完毕|今天走了那么远/.test(txt)) return false;
        }
        return true;
      });
      const outOptions = finalOptions.length ? finalOptions : ranked;

      return {
        status: 'matched',
        manual: false,
        matchLayer,
        confidence,
        topic: chosenTopic,
        secondaryTopics: rankedTopics.slice(1, 3).map(e => topics[e[0]]),
        facts: inputFacts,
        intentFrame,
        targetSweetSpot: target,
        safety: isSensitive,
        isBoundary,
        factRejected,
        timing: { matchMs, filterMs, rankMs },
        options: outOptions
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
